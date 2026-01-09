/**
 * @fileoverview CLI command for sparse-checkout operations
 *
 * This module implements the `gitx sparse-checkout` command, providing
 * functionality to manage sparse checkouts for large repositories.
 *
 * @module cli/commands/sparse-checkout
 *
 * @example
 * ```bash
 * # Initialize sparse checkout with cone mode
 * gitx sparse-checkout init --cone
 *
 * # Add directories to sparse checkout
 * gitx sparse-checkout add src/ lib/
 *
 * # Set specific directories
 * gitx sparse-checkout set src/ tests/
 *
 * # List current patterns
 * gitx sparse-checkout list
 *
 * # Disable sparse checkout
 * gitx sparse-checkout disable
 * ```
 */

import type { CommandContext } from '../index'
import {
  SparseManager,
  SparseError,
  type SparseConfig,
  type SparseStatus
} from '../../core/sparse'
import * as path from 'path'
import * as fs from 'fs/promises'

// ============================================================================
// Types
// ============================================================================

/**
 * Sparse-checkout subcommands.
 */
type SparseSubcommand = 'init' | 'set' | 'add' | 'reapply' | 'list' | 'disable' | 'status'

// ============================================================================
// Command Handler
// ============================================================================

/**
 * Handler for the sparse-checkout command.
 *
 * @description
 * Implements all sparse-checkout subcommands including init, set, add,
 * list, disable, and status.
 *
 * @param ctx - Command context
 *
 * @example
 * ```typescript
 * await sparseCheckoutCommand({
 *   cwd: '/path/to/repo',
 *   args: ['init', '--cone'],
 *   options: { cone: true },
 *   rawArgs: [],
 *   stdout: console.log,
 *   stderr: console.error
 * })
 * ```
 */
export async function sparseCheckoutCommand(ctx: CommandContext): Promise<void> {
  const { args, options, stdout, stderr, cwd } = ctx

  // Handle help
  if (options.help || options.h) {
    stdout(getHelp())
    return
  }

  // Determine subcommand
  const subcommand = args[0] as SparseSubcommand | undefined
  const subArgs = args.slice(1)

  if (!subcommand) {
    // Default to status if no subcommand
    await handleStatus(ctx)
    return
  }

  // Resolve git directory
  const gitDir = await findGitDir(cwd)
  if (!gitDir) {
    throw new Error('not a git repository (or any parent up to mount point /)')
  }

  const workDir = path.dirname(gitDir)
  const manager = new SparseManager(gitDir, workDir)

  try {
    switch (subcommand) {
      case 'init':
        await handleInit(manager, subArgs, options, stdout)
        break
      case 'set':
        await handleSet(manager, subArgs, options, stdout)
        break
      case 'add':
        await handleAdd(manager, subArgs, options, stdout)
        break
      case 'reapply':
        await handleReapply(manager, options, stdout)
        break
      case 'list':
        await handleList(manager, stdout)
        break
      case 'disable':
        await handleDisable(manager, options, stdout)
        break
      case 'status':
        await handleStatusWithManager(manager, stdout)
        break
      default:
        stderr(`Unknown subcommand: ${subcommand}`)
        stderr('')
        stdout(getHelp())
        throw new Error(`Unknown subcommand: ${subcommand}`)
    }
  } catch (err) {
    if (err instanceof SparseError) {
      throw new Error(`${err.message}${err.details ? `\n${err.details}` : ''}`)
    }
    throw err
  }
}

// ============================================================================
// Subcommand Handlers
// ============================================================================

/**
 * Handle the 'init' subcommand.
 */
async function handleInit(
  manager: SparseManager,
  args: string[],
  options: Record<string, unknown>,
  stdout: (msg: string) => void
): Promise<void> {
  const cone = options.cone !== false // Default to cone mode
  const noCone = options['no-cone'] === true || options.noCone === true
  const sparseIndex = options['sparse-index'] !== false && options.sparseIndex !== false

  const config = await manager.enable({
    cone: noCone ? false : cone,
    sparseIndex,
    patterns: args.length > 0 ? args : undefined,
    dryRun: Boolean(options.dryRun || options['dry-run'])
  })

  stdout('Initialized sparse checkout')
  stdout(`  Mode: ${config.cone ? 'cone' : 'pattern'}`)
  stdout(`  Sparse index: ${config.sparseIndex ? 'enabled' : 'disabled'}`)

  if (config.patterns.length > 0) {
    stdout(`  Initial patterns: ${config.patterns.length}`)
  }
}

/**
 * Handle the 'set' subcommand.
 */
async function handleSet(
  manager: SparseManager,
  args: string[],
  options: Record<string, unknown>,
  stdout: (msg: string) => void
): Promise<void> {
  if (args.length === 0 && !options.stdin) {
    throw new Error('No paths specified. Use: gitx sparse-checkout set <paths...>')
  }

  let patterns: string[]
  if (options.stdin) {
    // Read from stdin (not implemented in this version)
    throw new Error('--stdin is not yet supported')
  } else {
    patterns = args
  }

  const result = await manager.set(patterns, {
    dryRun: Boolean(options.dryRun || options['dry-run'])
  })

  stdout(`Set sparse checkout to ${result.length} patterns:`)
  for (const pattern of result) {
    if (!pattern.startsWith('!') && pattern !== '/*') {
      stdout(`  ${pattern}`)
    }
  }
}

/**
 * Handle the 'add' subcommand.
 */
async function handleAdd(
  manager: SparseManager,
  args: string[],
  options: Record<string, unknown>,
  stdout: (msg: string) => void
): Promise<void> {
  if (args.length === 0) {
    throw new Error('No paths specified. Use: gitx sparse-checkout add <paths...>')
  }

  const result = await manager.add(args, {
    dryRun: Boolean(options.dryRun || options['dry-run'])
  })

  stdout(`Added ${args.length} path(s) to sparse checkout:`)
  for (const arg of args) {
    stdout(`  ${arg}`)
  }
  stdout(`Total patterns: ${result.length}`)
}

/**
 * Handle the 'reapply' subcommand.
 */
async function handleReapply(
  manager: SparseManager,
  options: Record<string, unknown>,
  stdout: (msg: string) => void
): Promise<void> {
  const result = await manager.reapply()

  if (result.success) {
    stdout('Sparse checkout patterns reapplied')
    if (result.filesAffected > 0) {
      stdout(`Files affected: ${result.filesAffected}`)
    }
    if (result.warnings.length > 0) {
      for (const warning of result.warnings) {
        stdout(`Warning: ${warning}`)
      }
    }
  } else {
    throw new Error('Failed to reapply sparse checkout patterns')
  }
}

/**
 * Handle the 'list' subcommand.
 */
async function handleList(
  manager: SparseManager,
  stdout: (msg: string) => void
): Promise<void> {
  const patterns = await manager.list()

  if (patterns.length === 0) {
    stdout('No sparse checkout patterns defined')
    return
  }

  for (const pattern of patterns) {
    stdout(pattern)
  }
}

/**
 * Handle the 'disable' subcommand.
 */
async function handleDisable(
  manager: SparseManager,
  options: Record<string, unknown>,
  stdout: (msg: string) => void
): Promise<void> {
  await manager.disable({
    dryRun: Boolean(options.dryRun || options['dry-run'])
  })

  stdout('Sparse checkout disabled')
  stdout('Working tree now includes all files')
}

/**
 * Handle the 'status' subcommand with a manager.
 */
async function handleStatusWithManager(
  manager: SparseManager,
  stdout: (msg: string) => void
): Promise<void> {
  const status = await manager.status()
  outputStatus(status, stdout)
}

/**
 * Handle the 'status' subcommand without a manager.
 */
async function handleStatus(ctx: CommandContext): Promise<void> {
  const { stdout, cwd } = ctx

  const gitDir = await findGitDir(cwd)
  if (!gitDir) {
    throw new Error('not a git repository (or any parent up to mount point /)')
  }

  const workDir = path.dirname(gitDir)
  const manager = new SparseManager(gitDir, workDir)
  const status = await manager.status()

  outputStatus(status, stdout)
}

/**
 * Output status information.
 */
function outputStatus(status: SparseStatus, stdout: (msg: string) => void): void {
  if (!status.enabled) {
    stdout('Sparse checkout: disabled')
    stdout('')
    stdout('To enable sparse checkout, run:')
    stdout('  gitx sparse-checkout init')
    return
  }

  stdout('Sparse checkout: enabled')
  stdout(`Mode: ${status.cone ? 'cone' : 'pattern'}`)
  stdout(`Sparse index: ${status.sparseIndex ? 'enabled' : 'disabled'}`)
  stdout(`Patterns: ${status.patternCount}`)

  if (status.includedDirs.length > 0) {
    stdout('')
    stdout('Included directories:')
    for (const dir of status.includedDirs) {
      if (dir !== '/*' && !dir.startsWith('!')) {
        stdout(`  ${dir}`)
      }
    }
  }
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Find the .git directory starting from the given path.
 */
async function findGitDir(startPath: string): Promise<string | null> {
  let currentPath = path.resolve(startPath)

  while (true) {
    const gitPath = path.join(currentPath, '.git')

    try {
      const stat = await fs.stat(gitPath)
      if (stat.isDirectory()) {
        return gitPath
      }
      // Handle .git file (worktrees)
      if (stat.isFile()) {
        const content = await fs.readFile(gitPath, 'utf8')
        const match = content.match(/^gitdir:\s*(.+)$/m)
        if (match) {
          return path.resolve(currentPath, match[1].trim())
        }
      }
    } catch {
      // .git doesn't exist at this level
    }

    const parentPath = path.dirname(currentPath)
    if (parentPath === currentPath) {
      // Reached root
      return null
    }
    currentPath = parentPath
  }
}

/**
 * Get help text for the sparse-checkout command.
 */
function getHelp(): string {
  return `gitx sparse-checkout - Manage sparse checkouts

Usage: gitx sparse-checkout <subcommand> [options] [paths...]

Subcommands:
  init       Initialize sparse checkout (default: cone mode)
  set        Replace sparse patterns with specified paths
  add        Add paths to sparse checkout
  reapply    Reapply sparse patterns to working tree
  list       List current sparse patterns
  disable    Disable sparse checkout
  status     Show sparse checkout status (default)

Options:
  --cone           Use cone mode (directory-based, default)
  --no-cone        Use pattern mode (gitignore-style)
  --sparse-index   Enable sparse index optimization (default with cone)
  --dry-run        Show what would be done without making changes
  -h, --help       Show this help message

Examples:
  # Initialize with cone mode (recommended)
  gitx sparse-checkout init

  # Add directories to sparse checkout
  gitx sparse-checkout add src/ lib/ docs/

  # Set specific directories (replaces existing)
  gitx sparse-checkout set src/ tests/

  # View current configuration
  gitx sparse-checkout status

  # Disable sparse checkout
  gitx sparse-checkout disable

Cone Mode:
  Cone mode uses directory paths instead of patterns.
  It's faster and simpler - just specify which directories you want.

Pattern Mode:
  Pattern mode uses gitignore-style patterns for more flexibility.
  Enable with --no-cone flag.

Sparse Index:
  The sparse index optimization collapses unneeded tree entries,
  reducing index size for large repositories.`
}
