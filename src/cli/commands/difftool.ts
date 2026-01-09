/**
 * @fileoverview gitx difftool command
 *
 * This module implements the `gitx difftool` command which launches an external
 * diff tool to view changes. Features include:
 * - Support for configured diff.tool and diff.external settings
 * - Common tool support (vimdiff, meld, kdiff3, etc.)
 * - Temporary file management for content comparison
 * - Directory diff support
 * - Prompt control for launching tools
 *
 * @module cli/commands/difftool
 *
 * @example
 * // Show unstaged changes in external tool
 * gitx difftool
 *
 * @example
 * // Show staged changes in external tool
 * gitx difftool --staged
 *
 * @example
 * // Use specific tool
 * gitx difftool --tool=meld
 *
 * @example
 * // Compare specific file
 * gitx difftool HEAD~1 -- path/to/file.ts
 */

import type { CommandContext } from '../index'
import * as fs from 'fs/promises'
import * as path from 'path'
import {
  getConfiguredDiffTool,
  getDefaultDiffTool,
  resolveDiffTool,
  launchExternalDiffTool,
  createTempDiffFiles,
  isToolAvailable,
  getAvailableDiffTools,
  getDiffToolDescription,
  validateDiffToolConfig,
  type DiffToolConfig,
  type DiffToolName,
  KNOWN_DIFF_TOOLS,
} from '../../core/external-diff'
import {
  getUnstagedDiff,
  getStagedDiff,
  type DiffResult,
  type DiffEntry,
} from './diff'

// ============================================================================
// Types
// ============================================================================

/**
 * Options for the difftool command.
 */
export interface DiffToolOptions {
  /** Specific tool to use (overrides config) */
  tool?: DiffToolName
  /** Show staged changes */
  staged?: boolean
  /** Alias for staged */
  cached?: boolean
  /** Don't prompt before launching tool */
  noPrompt?: boolean
  /** Prompt before launching tool */
  prompt?: boolean
  /** Use directory diff mode */
  dirDiff?: boolean
  /** Trust tool's exit code for file differences */
  trustExitCode?: boolean
  /** Don't trust tool's exit code */
  noTrustExitCode?: boolean
  /** Show available tools */
  toolHelp?: boolean
  /** Commit to compare against */
  commit?: string
  /** GUI mode (use graphical tool) */
  gui?: boolean
  /** Specific file paths to diff */
  paths?: string[]
}

// ============================================================================
// Main Command Handler
// ============================================================================

/**
 * Execute the difftool command.
 *
 * @description Main entry point for the difftool command. Launches the configured
 * external diff tool for viewing changes. Supports various comparison modes
 * and tool configurations.
 *
 * @param ctx - Command context with cwd, options, and I/O functions
 *
 * @example
 * await difftoolCommand({
 *   cwd: '/repo',
 *   options: { tool: 'meld' },
 *   args: [],
 *   rawArgs: [],
 *   stdout: console.log,
 *   stderr: console.error
 * })
 */
export async function difftoolCommand(ctx: CommandContext): Promise<void> {
  const options: DiffToolOptions = {
    tool: ctx.options.tool as DiffToolName | undefined,
    staged: ctx.options.staged || ctx.options.cached,
    noPrompt: ctx.options.noPrompt || ctx.options['no-prompt'] || ctx.options.y,
    prompt: ctx.options.prompt,
    dirDiff: ctx.options.dirDiff || ctx.options['dir-diff'] || ctx.options.d,
    trustExitCode: ctx.options.trustExitCode || ctx.options['trust-exit-code'],
    noTrustExitCode: ctx.options.noTrustExitCode || ctx.options['no-trust-exit-code'],
    toolHelp: ctx.options.toolHelp || ctx.options['tool-help'],
    gui: ctx.options.gui || ctx.options.g,
    paths: ctx.rawArgs.length > 0 ? ctx.rawArgs : undefined,
  }

  // Handle --tool-help flag
  if (options.toolHelp) {
    await showToolHelp(ctx)
    return
  }

  // Get the diff tool to use
  const tool = await getDiffTool(ctx.cwd, options)

  if (!tool) {
    ctx.stderr('Error: No diff tool configured or available.')
    ctx.stderr('Set one with: git config diff.tool <toolname>')
    ctx.stderr('Or specify one with: gitx difftool --tool=<toolname>')
    ctx.stderr('Run "gitx difftool --tool-help" to see available tools.')
    throw new Error('No diff tool configured')
  }

  // Validate the tool configuration
  const validation = await validateDiffToolConfig(tool)
  if (!validation.valid) {
    ctx.stderr(`Error: ${validation.error}`)
    throw new Error(validation.error)
  }

  // Get the diff to display
  const diff = options.staged
    ? await getStagedDiff(ctx.cwd)
    : await getUnstagedDiff(ctx.cwd)

  if (diff.entries.length === 0) {
    ctx.stdout('No changes to show.')
    return
  }

  // Filter to specific paths if provided
  let entries = diff.entries
  if (options.paths && options.paths.length > 0) {
    entries = filterEntriesByPaths(entries, options.paths)
    if (entries.length === 0) {
      ctx.stdout('No changes in specified paths.')
      return
    }
  }

  // Launch tool for each changed file
  const shouldPrompt = options.prompt || (!options.noPrompt && tool.prompt)

  for (const entry of entries) {
    if (shouldPrompt) {
      const proceed = await promptForTool(ctx, entry.path, tool.name)
      if (!proceed) {
        continue
      }
    }

    await launchToolForEntry(ctx, tool, entry, options)
  }
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Get the diff tool to use based on options and configuration.
 */
async function getDiffTool(
  repoPath: string,
  options: DiffToolOptions
): Promise<DiffToolConfig | null> {
  // Command-line option takes precedence
  if (options.tool) {
    return resolveDiffTool(options.tool)
  }

  // Try configured tool
  const configured = await getConfiguredDiffTool(repoPath)
  if (configured) {
    return configured
  }

  // Fall back to platform default
  return getDefaultDiffTool()
}

/**
 * Show help for available diff tools.
 */
async function showToolHelp(ctx: CommandContext): Promise<void> {
  ctx.stdout('Available diff tools:')
  ctx.stdout('')

  const available = await getAvailableDiffTools()
  const allTools = Object.keys(KNOWN_DIFF_TOOLS)

  for (const toolName of allTools) {
    const isAvailable = available.includes(toolName)
    const status = isAvailable ? '[available]' : '[not found]'
    const description = getDiffToolDescription(toolName)
    ctx.stdout(`  ${toolName.padEnd(12)} ${status.padEnd(14)} ${description}`)
  }

  ctx.stdout('')
  ctx.stdout('Configure default tool:')
  ctx.stdout('  git config --global diff.tool <toolname>')
  ctx.stdout('')
  ctx.stdout('Use specific tool:')
  ctx.stdout('  gitx difftool --tool=<toolname>')
}

/**
 * Filter diff entries by specified paths.
 */
function filterEntriesByPaths(entries: DiffEntry[], paths: string[]): DiffEntry[] {
  return entries.filter((entry) => {
    return paths.some((p) => {
      // Match exact path or path prefix
      return entry.path === p || entry.path.startsWith(p + '/') ||
             (entry.oldPath && (entry.oldPath === p || entry.oldPath.startsWith(p + '/')))
    })
  })
}

/**
 * Prompt user before launching tool for a file.
 */
async function promptForTool(
  ctx: CommandContext,
  filePath: string,
  toolName: string
): Promise<boolean> {
  // In non-interactive mode, always proceed
  // For now, we'll always proceed since we don't have interactive input
  ctx.stdout(`Viewing ${filePath} with ${toolName}...`)
  return true
}

/**
 * Launch the diff tool for a specific entry.
 */
async function launchToolForEntry(
  ctx: CommandContext,
  tool: DiffToolConfig,
  entry: DiffEntry,
  options: DiffToolOptions
): Promise<void> {
  // Get old and new content for the file
  const { oldContent, newContent } = await getFileContents(ctx.cwd, entry)

  // Create temporary files
  const temps = await createTempDiffFiles(oldContent, newContent, entry.path)

  try {
    ctx.stdout(`Viewing ${entry.path}...`)

    // Launch the tool
    const result = await launchExternalDiffTool({
      tool: {
        ...tool,
        trustExitCode: options.noTrustExitCode
          ? false
          : options.trustExitCode ?? tool.trustExitCode,
      },
      leftPath: temps.leftPath,
      rightPath: temps.rightPath,
      leftLabel: `a/${entry.oldPath || entry.path}`,
      rightLabel: `b/${entry.path}`,
      wait: true,
      cwd: ctx.cwd,
    })

    if (result.error) {
      ctx.stderr(`Error launching ${tool.name}: ${result.error}`)
    }
  } finally {
    // Clean up temp files
    await temps.cleanup()
  }
}

/**
 * Get the old and new content for a diff entry.
 */
async function getFileContents(
  repoPath: string,
  entry: DiffEntry
): Promise<{ oldContent: string; newContent: string }> {
  const filePath = path.join(repoPath, entry.path)

  // Get new content from working tree
  let newContent = ''
  if (entry.status !== 'deleted') {
    try {
      newContent = await fs.readFile(filePath, 'utf-8')
    } catch {
      newContent = ''
    }
  }

  // For now, reconstruct old content from hunks
  // In a full implementation, this would read from the index/commits
  let oldContent = ''
  if (entry.status === 'added') {
    oldContent = ''
  } else if (entry.status === 'deleted') {
    // Reconstruct from deletion hunks
    for (const hunk of entry.hunks) {
      for (const line of hunk.lines) {
        if (line.type === 'deletion' || line.type === 'context') {
          oldContent += line.content + '\n'
        }
      }
    }
  } else {
    // For modified files, reconstruct from hunks
    // This is a simplified approach - real implementation would read from index
    for (const hunk of entry.hunks) {
      for (const line of hunk.lines) {
        if (line.type === 'deletion' || line.type === 'context') {
          oldContent += line.content + '\n'
        }
      }
    }
    if (!oldContent) {
      // If no hunks, use empty string for old content
      oldContent = newContent
    }
  }

  return { oldContent, newContent }
}

// ============================================================================
// Exported Functions
// ============================================================================

/**
 * List available diff tools.
 *
 * @returns Promise resolving to array of tool names with availability
 */
export async function listDiffTools(): Promise<Array<{ name: string; available: boolean; description: string }>> {
  const available = await getAvailableDiffTools()

  return Object.keys(KNOWN_DIFF_TOOLS).map((name) => ({
    name,
    available: available.includes(name),
    description: getDiffToolDescription(name),
  }))
}

/**
 * Set the diff tool for a repository.
 *
 * @param repoPath - Path to the repository
 * @param toolName - Name of the tool to set
 * @returns Promise resolving when complete
 */
export async function setDiffTool(repoPath: string, toolName: DiffToolName): Promise<void> {
  const configPath = path.join(repoPath, '.git', 'config')

  try {
    let content = await fs.readFile(configPath, 'utf-8')

    // Check if [diff] section exists
    if (content.includes('[diff]')) {
      // Update existing tool setting or add new one
      if (content.match(/\[diff\][\s\S]*?tool\s*=/m)) {
        content = content.replace(
          /(\[diff\][\s\S]*?)tool\s*=\s*\S+/m,
          `$1tool = ${toolName}`
        )
      } else {
        content = content.replace(
          /\[diff\]/,
          `[diff]\n\ttool = ${toolName}`
        )
      }
    } else {
      // Add [diff] section
      content += `\n[diff]\n\ttool = ${toolName}\n`
    }

    await fs.writeFile(configPath, content)
  } catch {
    throw new Error(`Failed to update config at ${configPath}`)
  }
}

/**
 * Configure a custom diff tool.
 *
 * @param repoPath - Path to the repository
 * @param name - Name for the custom tool
 * @param cmd - Command template for the tool
 * @returns Promise resolving when complete
 */
export async function configureDiffTool(
  repoPath: string,
  name: string,
  cmd: string
): Promise<void> {
  const configPath = path.join(repoPath, '.git', 'config')

  try {
    let content = await fs.readFile(configPath, 'utf-8')

    // Add or update [difftool "name"] section
    const sectionRegex = new RegExp(`\\[difftool\\s+"?${name}"?\\][\\s\\S]*?(?=\\[|$)`, 'm')

    if (sectionRegex.test(content)) {
      // Update existing section
      content = content.replace(sectionRegex, `[difftool "${name}"]\n\tcmd = ${cmd}\n`)
    } else {
      // Add new section
      content += `\n[difftool "${name}"]\n\tcmd = ${cmd}\n`
    }

    await fs.writeFile(configPath, content)
  } catch {
    throw new Error(`Failed to update config at ${configPath}`)
  }
}
