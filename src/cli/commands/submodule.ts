/**
 * @fileoverview Git Submodule Command
 *
 * This module implements the `gitx submodule` command which manages
 * submodules (nested repositories) within a parent repository.
 *
 * Subcommands:
 * - `add <url> [<path>]` - Add a new submodule
 * - `init [<path>...]` - Initialize submodules
 * - `update [<path>...]` - Update submodules
 * - `status [<path>...]` - Show submodule status
 * - `deinit <path>...` - De-initialize submodules
 * - `sync [<path>...]` - Sync submodule URLs
 * - `foreach <command>` - Run command in each submodule
 *
 * @module cli/commands/submodule
 *
 * @example
 * // Add a new submodule
 * // gitx submodule add https://github.com/example/lib.git libs/example
 *
 * // Initialize and update all submodules
 * // gitx submodule update --init
 *
 * // Show submodule status
 * // gitx submodule status
 */

import * as path from 'path'
import type { CommandContext } from '../index'
import {
  SubmoduleManager,
  SubmoduleError,
  Submodule,
  SubmoduleStatus,
  AddSubmoduleOptions,
  InitSubmoduleOptions,
  UpdateSubmoduleOptions,
  StatusSubmoduleOptions,
  DeinitSubmoduleOptions,
  SyncSubmoduleOptions
} from '../../core/submodule'

// ============================================================================
// Command Handler
// ============================================================================

/**
 * Execute the submodule command from the CLI.
 *
 * @description Main entry point for the `gitx submodule` command. Routes to
 * the appropriate subcommand handler based on the first argument.
 *
 * @param ctx - Command context with cwd, args, options, and output functions
 * @returns Promise that resolves when command completes
 * @throws {Error} If not in a git repository
 * @throws {Error} If subcommand is missing or unknown
 *
 * @example
 * // CLI usage examples
 * // gitx submodule add https://example.com/repo.git libs/repo
 * // gitx submodule init
 * // gitx submodule update --init --recursive
 * // gitx submodule status
 * // gitx submodule deinit libs/old
 * // gitx submodule sync
 */
export async function submoduleCommand(ctx: CommandContext): Promise<void> {
  const { cwd, args, options, stdout, stderr } = ctx

  // Find .git directory
  const gitDir = path.join(cwd, '.git')

  // Handle help flag
  if (options.help || options.h) {
    stdout(getHelp())
    return
  }

  // Get subcommand
  const subcommand = args[0]

  // Default to 'status' if no subcommand
  if (!subcommand) {
    const manager = new SubmoduleManager(gitDir, cwd)
    await handleStatus(manager, [], options, stdout)
    return
  }

  const manager = new SubmoduleManager(gitDir, cwd)

  switch (subcommand) {
    case 'add':
      await handleAdd(manager, args.slice(1), options, stdout, stderr, cwd)
      break

    case 'init':
      await handleInit(manager, args.slice(1), options, stdout)
      break

    case 'update':
      await handleUpdate(manager, args.slice(1), options, stdout)
      break

    case 'status':
      await handleStatus(manager, args.slice(1), options, stdout)
      break

    case 'deinit':
      await handleDeinit(manager, args.slice(1), options, stdout)
      break

    case 'sync':
      await handleSync(manager, args.slice(1), options, stdout)
      break

    case 'foreach':
      await handleForeach(manager, args.slice(1), options, stdout, stderr)
      break

    case 'summary':
      await handleSummary(manager, args.slice(1), options, stdout)
      break

    default:
      throw new Error(
        `Unknown subcommand: ${subcommand}. Run "gitx submodule --help" for usage.`
      )
  }
}

// ============================================================================
// Subcommand Handlers
// ============================================================================

/**
 * Handle the 'submodule add' subcommand.
 */
async function handleAdd(
  manager: SubmoduleManager,
  args: string[],
  options: Record<string, any>,
  stdout: (msg: string) => void,
  stderr: (msg: string) => void,
  cwd: string
): Promise<void> {
  if (args.length < 1) {
    throw new Error('Usage: gitx submodule add [options] <repository> [<path>]')
  }

  const url = args[0]
  // If path is not provided, derive it from the URL
  let submodulePath = args[1]
  if (!submodulePath) {
    // Extract repo name from URL
    const urlParts = url.replace(/\.git$/, '').split('/')
    submodulePath = urlParts[urlParts.length - 1]
  }

  const addOptions: AddSubmoduleOptions = {
    branch: options.branch || options.b,
    name: options.name,
    depth: options.depth,
    force: options.force || options.f,
    reference: options.reference,
    dryRun: options.dryRun || options.n
  }

  try {
    const submodule = await manager.add(submodulePath, url, addOptions)

    if (addOptions.dryRun) {
      stdout(`Would add submodule '${submodule.path}' from ${submodule.url}`)
    } else {
      stdout(`Cloning into '${submodule.path}'...`)
      stdout(`Submodule path '${submodule.path}': checked out`)
    }
  } catch (e) {
    if (e instanceof SubmoduleError) {
      throw new Error(e.message)
    }
    throw e
  }
}

/**
 * Handle the 'submodule init' subcommand.
 */
async function handleInit(
  manager: SubmoduleManager,
  args: string[],
  options: Record<string, any>,
  stdout: (msg: string) => void
): Promise<void> {
  const initOptions: InitSubmoduleOptions = {
    paths: args.length > 0 ? args : undefined,
    dryRun: options.dryRun || options.n
  }

  const initialized = await manager.init(initOptions)

  if (initialized.length === 0) {
    stdout('No submodule mapping found in .gitmodules for path(s)')
  } else {
    for (const path of initialized) {
      if (initOptions.dryRun) {
        stdout(`Would initialize submodule '${path}'`)
      } else {
        stdout(`Submodule '${path}' registered for path '${path}'`)
      }
    }
  }
}

/**
 * Handle the 'submodule update' subcommand.
 */
async function handleUpdate(
  manager: SubmoduleManager,
  args: string[],
  options: Record<string, any>,
  stdout: (msg: string) => void
): Promise<void> {
  const updateOptions: UpdateSubmoduleOptions = {
    paths: args.length > 0 ? args : undefined,
    init: options.init,
    recursive: options.recursive,
    remote: options.remote,
    force: options.force || options.f,
    merge: options.merge,
    rebase: options.rebase,
    depth: options.depth,
    dryRun: options.dryRun || options.n
  }

  const updated = await manager.update(updateOptions)

  if (updated.length === 0) {
    stdout('No submodule mapping found in .gitmodules')
  } else {
    for (const path of updated) {
      if (updateOptions.dryRun) {
        stdout(`Would update submodule '${path}'`)
      } else {
        stdout(`Submodule path '${path}': checked out`)
      }
    }
  }
}

/**
 * Handle the 'submodule status' subcommand.
 */
async function handleStatus(
  manager: SubmoduleManager,
  args: string[],
  options: Record<string, any>,
  stdout: (msg: string) => void
): Promise<void> {
  const statusOptions: StatusSubmoduleOptions = {
    paths: args.length > 0 ? args : undefined,
    recursive: options.recursive,
    cached: options.cached
  }

  const statuses = await manager.status(statusOptions)

  if (statuses.length === 0) {
    // No submodules - output nothing (like git)
    return
  }

  for (const status of statuses) {
    let line = status.status
    if (status.commit) {
      line += status.commit.substring(0, 7)
    } else {
      line += '-------'
    }
    line += ` ${status.path}`

    // Add description in parentheses if not up to date
    if (status.status !== ' ') {
      line += ` (${status.description})`
    }

    stdout(line)
  }
}

/**
 * Handle the 'submodule deinit' subcommand.
 */
async function handleDeinit(
  manager: SubmoduleManager,
  args: string[],
  options: Record<string, any>,
  stdout: (msg: string) => void
): Promise<void> {
  const deinitOptions: DeinitSubmoduleOptions = {
    paths: args.length > 0 ? args : undefined,
    force: options.force || options.f,
    dryRun: options.dryRun || options.n
  }

  // Deinit requires at least one path or --all
  if (!deinitOptions.paths && !options.all) {
    throw new Error("Usage: gitx submodule deinit [--force] <path>... or '--all'")
  }

  const deinitialized = await manager.deinit(deinitOptions)

  for (const path of deinitialized) {
    if (deinitOptions.dryRun) {
      stdout(`Would de-initialize submodule '${path}'`)
    } else {
      stdout(`Cleared directory '${path}'`)
      stdout(`Submodule '${path}' unregistered for path '${path}'`)
    }
  }
}

/**
 * Handle the 'submodule sync' subcommand.
 */
async function handleSync(
  manager: SubmoduleManager,
  args: string[],
  options: Record<string, any>,
  stdout: (msg: string) => void
): Promise<void> {
  const syncOptions: SyncSubmoduleOptions = {
    paths: args.length > 0 ? args : undefined,
    recursive: options.recursive,
    dryRun: options.dryRun || options.n
  }

  const synced = await manager.sync(syncOptions)

  for (const path of synced) {
    if (syncOptions.dryRun) {
      stdout(`Would sync submodule URL for '${path}'`)
    } else {
      stdout(`Synchronizing submodule url for '${path}'`)
    }
  }
}

/**
 * Handle the 'submodule foreach' subcommand.
 */
async function handleForeach(
  manager: SubmoduleManager,
  args: string[],
  options: Record<string, any>,
  stdout: (msg: string) => void,
  stderr: (msg: string) => void
): Promise<void> {
  if (args.length < 1) {
    throw new Error('Usage: gitx submodule foreach <command>')
  }

  const command = args.join(' ')
  const submodules = await manager.list()

  for (const sm of submodules) {
    stdout(`Entering '${sm.path}'`)
    // In a full implementation, we would execute the command here
    // For now, just show what would be executed
    stdout(`  Would run: ${command}`)
  }
}

/**
 * Handle the 'submodule summary' subcommand.
 */
async function handleSummary(
  manager: SubmoduleManager,
  args: string[],
  options: Record<string, any>,
  stdout: (msg: string) => void
): Promise<void> {
  const submodules = await manager.list()

  if (submodules.length === 0) {
    return
  }

  stdout('Submodule summary:')
  for (const sm of submodules) {
    stdout(`* ${sm.path} ${sm.commit?.substring(0, 7) ?? '(uninitialized)'}:`)
    stdout(`  ${sm.isInitialized ? 'Initialized' : 'Not initialized'}`)
    if (sm.branch) {
      stdout(`  Branch: ${sm.branch}`)
    }
    stdout(`  URL: ${sm.url}`)
  }
}

// ============================================================================
// Help Text
// ============================================================================

/**
 * Get the help text for the submodule command.
 */
function getHelp(): string {
  return `gitx submodule - Initialize, update, or inspect submodules

Usage: gitx submodule [--quiet] [--cached] [<subcommand>] [<options>]

Subcommands:
  add <repository> [<path>]   Add a submodule at the given path
  init [<path>...]           Initialize submodule configuration
  update [<path>...]         Clone/update submodules
  status [<path>...]         Show submodule status
  deinit <path>...           Unregister submodules
  sync [<path>...]           Sync submodule URLs
  foreach <command>          Run a command in each submodule
  summary [<path>...]        Show commit summary

Options for 'add':
  -b, --branch <branch>    Branch to track
  --name <name>            Custom name for the submodule
  --depth <n>              Create a shallow clone
  -f, --force              Force add even if path exists
  --reference <repo>       Reference repository for faster clone

Options for 'update':
  --init                   Initialize before update
  --recursive              Update nested submodules
  --remote                 Use tracking branch instead of recorded commit
  -f, --force              Force update discarding local changes
  --merge                  Merge local changes
  --rebase                 Rebase local changes
  --depth <n>              Shallow clone depth

Options for 'deinit':
  -f, --force              Force deinit even with local changes
  --all                    Deinit all submodules

Options for 'sync':
  --recursive              Sync recursively

Options for 'foreach':
  --recursive              Run in nested submodules too
  --quiet                  Only print errors

Common options:
  -n, --dry-run            Show what would be done
  -q, --quiet              Suppress output
  -h, --help               Show this help

Examples:
  gitx submodule add https://github.com/lib/common.git libs/common
  gitx submodule update --init --recursive
  gitx submodule status
  gitx submodule sync --recursive
  gitx submodule deinit libs/old`
}
