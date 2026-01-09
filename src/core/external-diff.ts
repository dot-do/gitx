/**
 * @fileoverview External Diff Tool Integration
 *
 * This module provides integration with external diff tools like vimdiff, meld,
 * kdiff3, and others. It handles:
 * - Configuration for diff.tool and diff.external settings
 * - Tool discovery and execution
 * - Temporary file management for passing content to external tools
 * - Support for common diff tool conventions
 *
 * @module core/external-diff
 *
 * @example
 * // Launch configured external diff tool
 * import { launchExternalDiffTool, getConfiguredDiffTool } from './core/external-diff'
 *
 * const tool = await getConfiguredDiffTool(repoPath)
 * await launchExternalDiffTool({
 *   tool,
 *   leftPath: '/tmp/old.ts',
 *   rightPath: '/tmp/new.ts',
 *   leftLabel: 'a/file.ts',
 *   rightLabel: 'b/file.ts'
 * })
 */

import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import { spawn, type ChildProcess } from 'child_process'

// ============================================================================
// Types
// ============================================================================

/**
 * Supported external diff tools.
 */
export type DiffToolName =
  | 'vimdiff'
  | 'meld'
  | 'kdiff3'
  | 'opendiff'
  | 'p4merge'
  | 'bcompare'
  | 'araxis'
  | 'winmerge'
  | 'diffuse'
  | 'tkdiff'
  | 'xxdiff'
  | 'emerge'
  | 'gvimdiff'
  | 'ecmerge'
  | 'diffmerge'
  | 'code'
  | string

/**
 * Configuration for an external diff tool.
 */
export interface DiffToolConfig {
  /** Name of the diff tool */
  name: DiffToolName
  /** Path to the executable (if not in PATH) */
  path?: string
  /** Command template with placeholders ($LOCAL, $REMOTE, $MERGED, $BASE) */
  cmd?: string
  /** Whether this tool can handle directory diffs */
  supportsDirectoryDiff?: boolean
  /** Whether this tool should be run with --wait or similar */
  trustExitCode?: boolean
  /** Whether to prompt before launching */
  prompt?: boolean
}

/**
 * Options for launching an external diff tool.
 */
export interface LaunchDiffToolOptions {
  /** The diff tool configuration to use */
  tool: DiffToolConfig
  /** Path to the left/old file */
  leftPath: string
  /** Path to the right/new file */
  rightPath: string
  /** Label for the left file (shown in tool UI) */
  leftLabel?: string
  /** Label for the right file (shown in tool UI) */
  rightLabel?: string
  /** Whether to wait for the tool to exit */
  wait?: boolean
  /** Working directory for the tool */
  cwd?: string
}

/**
 * Result of launching an external diff tool.
 */
export interface LaunchDiffToolResult {
  /** Exit code from the tool (if waited) */
  exitCode?: number
  /** The child process (if not waited) */
  process?: ChildProcess
  /** Whether files were different (from exit code) */
  filesDiffer?: boolean
  /** Error message if launch failed */
  error?: string
}

/**
 * Options for creating temporary diff files.
 */
export interface TempDiffFileOptions {
  /** Content for the file */
  content: string | Uint8Array
  /** Original filename (used for extension detection) */
  originalName: string
  /** Prefix for temp file name */
  prefix?: string
  /** Label to include in filename */
  label?: string
}

/**
 * Result of creating temporary files for diff.
 */
export interface TempDiffFiles {
  /** Path to the left/old temp file */
  leftPath: string
  /** Path to the right/new temp file */
  rightPath: string
  /** Cleanup function to remove temp files */
  cleanup: () => Promise<void>
}

// ============================================================================
// Constants
// ============================================================================

/**
 * Default configurations for common diff tools.
 */
export const KNOWN_DIFF_TOOLS: Record<string, Partial<DiffToolConfig>> = {
  vimdiff: {
    cmd: 'vimdiff "$LOCAL" "$REMOTE"',
    trustExitCode: false,
  },
  gvimdiff: {
    cmd: 'gvimdiff -f "$LOCAL" "$REMOTE"',
    trustExitCode: false,
  },
  meld: {
    cmd: 'meld "$LOCAL" "$REMOTE"',
    trustExitCode: true,
    supportsDirectoryDiff: true,
  },
  kdiff3: {
    cmd: 'kdiff3 "$LOCAL" "$REMOTE"',
    trustExitCode: true,
    supportsDirectoryDiff: true,
  },
  opendiff: {
    cmd: 'opendiff "$LOCAL" "$REMOTE"',
    trustExitCode: false,
  },
  p4merge: {
    cmd: 'p4merge "$LOCAL" "$REMOTE"',
    trustExitCode: false,
  },
  bcompare: {
    cmd: 'bcompare "$LOCAL" "$REMOTE"',
    trustExitCode: true,
    supportsDirectoryDiff: true,
  },
  araxis: {
    cmd: 'araxiscompare "$LOCAL" "$REMOTE"',
    trustExitCode: true,
  },
  winmerge: {
    cmd: 'WinMergeU "$LOCAL" "$REMOTE"',
    trustExitCode: true,
    supportsDirectoryDiff: true,
  },
  diffuse: {
    cmd: 'diffuse "$LOCAL" "$REMOTE"',
    trustExitCode: false,
  },
  tkdiff: {
    cmd: 'tkdiff "$LOCAL" "$REMOTE"',
    trustExitCode: false,
  },
  xxdiff: {
    cmd: 'xxdiff "$LOCAL" "$REMOTE"',
    trustExitCode: false,
  },
  emerge: {
    cmd: 'emacsclient --eval "(ediff-files \\"$LOCAL\\" \\"$REMOTE\\")"',
    trustExitCode: false,
  },
  ecmerge: {
    cmd: 'ecmerge "$LOCAL" "$REMOTE"',
    trustExitCode: true,
  },
  diffmerge: {
    cmd: 'diffmerge "$LOCAL" "$REMOTE"',
    trustExitCode: true,
  },
  code: {
    cmd: 'code --wait --diff "$LOCAL" "$REMOTE"',
    trustExitCode: false,
  },
}

/**
 * Platform-specific default diff tools.
 */
const PLATFORM_DEFAULT_TOOLS: Record<string, DiffToolName[]> = {
  darwin: ['opendiff', 'meld', 'kdiff3', 'vimdiff'],
  linux: ['meld', 'kdiff3', 'vimdiff', 'diffuse'],
  win32: ['winmerge', 'bcompare', 'p4merge', 'kdiff3'],
}

// ============================================================================
// Configuration Functions
// ============================================================================

/**
 * Get the configured diff tool for a repository.
 *
 * @description Reads the diff.tool configuration from gitx config,
 * falling back to diff.external if not set.
 *
 * @param repoPath - Path to the repository
 * @returns Promise resolving to DiffToolConfig or null if not configured
 *
 * @example
 * const tool = await getConfiguredDiffTool('/path/to/repo')
 * if (tool) {
 *   console.log(`Using ${tool.name}`)
 * }
 */
export async function getConfiguredDiffTool(repoPath: string): Promise<DiffToolConfig | null> {
  try {
    // Try to read from .git/config or gitx config
    const gitConfigPath = path.join(repoPath, '.git', 'config')
    const content = await fs.readFile(gitConfigPath, 'utf-8').catch(() => '')

    // Parse diff.tool setting
    const toolMatch = content.match(/\[diff\][\s\S]*?tool\s*=\s*(\S+)/m)
    if (toolMatch) {
      const toolName = toolMatch[1]
      return resolveDiffTool(toolName, content)
    }

    // Try diff.external
    const externalMatch = content.match(/\[diff\][\s\S]*?external\s*=\s*(.+)/m)
    if (externalMatch) {
      return {
        name: 'external',
        cmd: externalMatch[1].trim(),
        trustExitCode: false,
      }
    }

    return null
  } catch {
    return null
  }
}

/**
 * Get the default diff tool for the current platform.
 *
 * @description Returns the first available diff tool from the platform's
 * default list, checking if each tool is installed.
 *
 * @returns Promise resolving to DiffToolConfig or null if none found
 *
 * @example
 * const tool = await getDefaultDiffTool()
 * if (tool) {
 *   console.log(`Default tool: ${tool.name}`)
 * }
 */
export async function getDefaultDiffTool(): Promise<DiffToolConfig | null> {
  const platform = os.platform()
  const defaults = PLATFORM_DEFAULT_TOOLS[platform] || PLATFORM_DEFAULT_TOOLS.linux

  for (const toolName of defaults) {
    const isAvailable = await isToolAvailable(toolName)
    if (isAvailable) {
      return resolveDiffTool(toolName)
    }
  }

  return null
}

/**
 * Resolve a diff tool name to its full configuration.
 *
 * @param name - Name of the diff tool
 * @param gitConfig - Optional git config content for custom tool definitions
 * @returns DiffToolConfig with defaults applied
 */
export function resolveDiffTool(name: DiffToolName, gitConfig?: string): DiffToolConfig {
  // Check for known tool defaults
  const known = KNOWN_DIFF_TOOLS[name]
  if (known) {
    return {
      name,
      ...known,
    }
  }

  // Check for custom tool definition in git config
  if (gitConfig) {
    const customMatch = gitConfig.match(
      new RegExp(`\\[difftool\\s+"?${name}"?\\]([\\s\\S]*?)(?=\\[|$)`, 'm')
    )
    if (customMatch) {
      const toolSection = customMatch[1]
      const cmdMatch = toolSection.match(/cmd\s*=\s*(.+)/m)
      const pathMatch = toolSection.match(/path\s*=\s*(.+)/m)
      const trustMatch = toolSection.match(/trustExitCode\s*=\s*(true|false)/m)

      return {
        name,
        cmd: cmdMatch?.[1]?.trim(),
        path: pathMatch?.[1]?.trim(),
        trustExitCode: trustMatch?.[1] === 'true',
      }
    }
  }

  // Fallback to simple command
  return {
    name,
    cmd: `${name} "$LOCAL" "$REMOTE"`,
    trustExitCode: false,
  }
}

/**
 * Check if a diff tool is available in the system PATH.
 *
 * @param toolName - Name of the tool to check
 * @returns Promise resolving to true if available
 */
export async function isToolAvailable(toolName: string): Promise<boolean> {
  return new Promise((resolve) => {
    const cmd = os.platform() === 'win32' ? 'where' : 'which'
    const proc = spawn(cmd, [toolName], { stdio: 'ignore' })

    proc.on('close', (code) => {
      resolve(code === 0)
    })

    proc.on('error', () => {
      resolve(false)
    })
  })
}

/**
 * Get a list of all available diff tools on the system.
 *
 * @returns Promise resolving to array of available tool names
 */
export async function getAvailableDiffTools(): Promise<DiffToolName[]> {
  const available: DiffToolName[] = []

  for (const toolName of Object.keys(KNOWN_DIFF_TOOLS)) {
    if (await isToolAvailable(toolName)) {
      available.push(toolName)
    }
  }

  return available
}

// ============================================================================
// Tool Execution Functions
// ============================================================================

/**
 * Launch an external diff tool.
 *
 * @description Spawns the configured diff tool with the provided file paths.
 * Handles command template expansion and platform-specific considerations.
 *
 * @param options - Launch options including tool config and file paths
 * @returns Promise resolving to LaunchDiffToolResult
 *
 * @example
 * const result = await launchExternalDiffTool({
 *   tool: { name: 'meld', cmd: 'meld "$LOCAL" "$REMOTE"' },
 *   leftPath: '/tmp/old.ts',
 *   rightPath: '/tmp/new.ts',
 *   wait: true
 * })
 * console.log(`Exit code: ${result.exitCode}`)
 */
export async function launchExternalDiffTool(
  options: LaunchDiffToolOptions
): Promise<LaunchDiffToolResult> {
  const { tool, leftPath, rightPath, leftLabel, rightLabel, wait = true, cwd } = options

  // Expand command template
  const cmdTemplate = tool.cmd || `${tool.path || tool.name} "$LOCAL" "$REMOTE"`
  const expandedCmd = expandCommandTemplate(cmdTemplate, {
    LOCAL: leftPath,
    REMOTE: rightPath,
    BASE: leftPath, // For 3-way merge compatibility
    MERGED: rightPath, // For 3-way merge compatibility
  })

  // Parse command into executable and args
  const { executable, args } = parseCommand(expandedCmd)

  return new Promise((resolve) => {
    const proc = spawn(executable, args, {
      cwd: cwd || process.cwd(),
      stdio: 'inherit',
      shell: os.platform() === 'win32',
    })

    if (!wait) {
      proc.unref()
      resolve({ process: proc })
      return
    }

    proc.on('close', (code) => {
      resolve({
        exitCode: code ?? 0,
        filesDiffer: tool.trustExitCode ? code === 1 : undefined,
      })
    })

    proc.on('error', (err) => {
      resolve({
        exitCode: 1,
        error: err.message,
      })
    })
  })
}

/**
 * Expand a command template with variable substitutions.
 *
 * @param template - Command template with $VAR or ${VAR} placeholders
 * @param vars - Variables to substitute
 * @returns Expanded command string
 */
export function expandCommandTemplate(
  template: string,
  vars: Record<string, string>
): string {
  let result = template

  for (const [key, value] of Object.entries(vars)) {
    // Handle both $VAR and ${VAR} formats
    result = result.replace(new RegExp(`\\$${key}\\b`, 'g'), value)
    result = result.replace(new RegExp(`\\$\\{${key}\\}`, 'g'), value)
  }

  return result
}

/**
 * Parse a command string into executable and arguments.
 *
 * @param cmd - Full command string
 * @returns Object with executable and args array
 */
function parseCommand(cmd: string): { executable: string; args: string[] } {
  // Simple shell-style parsing
  const tokens: string[] = []
  let current = ''
  let inQuote = false
  let quoteChar = ''

  for (const char of cmd) {
    if (inQuote) {
      if (char === quoteChar) {
        inQuote = false
      } else {
        current += char
      }
    } else if (char === '"' || char === "'") {
      inQuote = true
      quoteChar = char
    } else if (char === ' ' || char === '\t') {
      if (current) {
        tokens.push(current)
        current = ''
      }
    } else {
      current += char
    }
  }

  if (current) {
    tokens.push(current)
  }

  return {
    executable: tokens[0] || '',
    args: tokens.slice(1),
  }
}

// ============================================================================
// Temporary File Management
// ============================================================================

/**
 * Create temporary files for diff comparison.
 *
 * @description Creates temporary files with the provided content for passing
 * to external diff tools. Returns a cleanup function to remove the files.
 *
 * @param leftContent - Content for the left/old file
 * @param rightContent - Content for the right/new file
 * @param originalName - Original filename (for extension)
 * @returns Promise resolving to TempDiffFiles with paths and cleanup function
 *
 * @example
 * const temps = await createTempDiffFiles(
 *   'old content',
 *   'new content',
 *   'file.ts'
 * )
 * try {
 *   await launchExternalDiffTool({ tool, leftPath: temps.leftPath, rightPath: temps.rightPath })
 * } finally {
 *   await temps.cleanup()
 * }
 */
export async function createTempDiffFiles(
  leftContent: string | Uint8Array,
  rightContent: string | Uint8Array,
  originalName: string
): Promise<TempDiffFiles> {
  const ext = path.extname(originalName) || '.txt'
  const baseName = path.basename(originalName, ext)
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-difftool-'))

  const leftPath = path.join(tmpDir, `${baseName}_OLD${ext}`)
  const rightPath = path.join(tmpDir, `${baseName}_NEW${ext}`)

  await Promise.all([
    fs.writeFile(leftPath, leftContent),
    fs.writeFile(rightPath, rightContent),
  ])

  return {
    leftPath,
    rightPath,
    cleanup: async () => {
      await fs.rm(tmpDir, { recursive: true, force: true })
    },
  }
}

/**
 * Create a temporary file with labeled content.
 *
 * @param options - Options for creating the temp file
 * @returns Promise resolving to the temp file path
 */
export async function createTempDiffFile(options: TempDiffFileOptions): Promise<string> {
  const { content, originalName, prefix = 'gitx', label = '' } = options
  const ext = path.extname(originalName) || '.txt'
  const baseName = path.basename(originalName, ext)
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), `${prefix}-`))

  const fileName = label ? `${baseName}_${label}${ext}` : `${baseName}${ext}`
  const filePath = path.join(tmpDir, fileName)

  await fs.writeFile(filePath, content)

  return filePath
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Get a human-readable description of a diff tool.
 *
 * @param name - Tool name
 * @returns Description string
 */
export function getDiffToolDescription(name: DiffToolName): string {
  const descriptions: Record<string, string> = {
    vimdiff: 'Vim diff mode (terminal)',
    gvimdiff: 'GVim diff mode (graphical)',
    meld: 'Meld (graphical, GTK)',
    kdiff3: 'KDiff3 (graphical, Qt)',
    opendiff: 'FileMerge (macOS)',
    p4merge: 'Perforce P4Merge (graphical)',
    bcompare: 'Beyond Compare (graphical)',
    araxis: 'Araxis Merge (graphical)',
    winmerge: 'WinMerge (Windows)',
    diffuse: 'Diffuse (graphical)',
    tkdiff: 'TkDiff (graphical, Tcl/Tk)',
    xxdiff: 'xxdiff (graphical)',
    emerge: 'Emacs ediff mode',
    ecmerge: 'ECMerge (graphical)',
    diffmerge: 'DiffMerge (graphical)',
    code: 'Visual Studio Code',
  }

  return descriptions[name] || `${name} diff tool`
}

/**
 * Validate that a diff tool configuration is correct.
 *
 * @param config - Tool configuration to validate
 * @returns Object with valid flag and any error message
 */
export async function validateDiffToolConfig(
  config: DiffToolConfig
): Promise<{ valid: boolean; error?: string }> {
  // Check if tool exists
  const toolPath = config.path || config.name
  const available = await isToolAvailable(toolPath)

  if (!available) {
    return {
      valid: false,
      error: `Diff tool '${config.name}' not found. Make sure it is installed and in your PATH.`,
    }
  }

  // Validate command template if provided
  if (config.cmd) {
    if (!config.cmd.includes('$LOCAL') || !config.cmd.includes('$REMOTE')) {
      return {
        valid: false,
        error: 'Command template must include $LOCAL and $REMOTE placeholders.',
      }
    }
  }

  return { valid: true }
}
