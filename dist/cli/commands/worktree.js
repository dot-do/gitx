/**
 * @fileoverview Git Worktree Command
 *
 * This module implements the `gitx worktree` command which manages
 * multiple working trees attached to a single repository.
 *
 * Subcommands:
 * - `add <path> [branch]` - Create a new worktree
 * - `list` - List all worktrees
 * - `remove <path>` - Remove a worktree
 * - `prune` - Prune stale worktree metadata
 * - `lock <path>` - Lock a worktree
 * - `unlock <path>` - Unlock a worktree
 * - `move <path> <new-path>` - Move a worktree
 *
 * @module cli/commands/worktree
 *
 * @example
 * // Add a new worktree
 * // gitx worktree add ../feature-branch feature/new
 *
 * // List all worktrees
 * // gitx worktree list
 *
 * // Remove a worktree
 * // gitx worktree remove ../feature-branch
 */
import * as path from 'path';
import { WorktreeManager, WorktreeError } from '../../core/worktree';
// ============================================================================
// Command Handler
// ============================================================================
/**
 * Execute the worktree command from the CLI.
 *
 * @description Main entry point for the `gitx worktree` command. Routes to
 * the appropriate subcommand handler based on the first argument.
 *
 * @param ctx - Command context with cwd, args, options, and output functions
 * @returns Promise that resolves when command completes
 * @throws {Error} If not in a git repository
 * @throws {Error} If subcommand is missing or unknown
 *
 * @example
 * // CLI usage examples
 * // gitx worktree add ../feature feature/new  - Create worktree
 * // gitx worktree list                        - List worktrees
 * // gitx worktree remove ../feature           - Remove worktree
 * // gitx worktree prune                       - Prune stale metadata
 * // gitx worktree lock ../feature             - Lock worktree
 * // gitx worktree unlock ../feature           - Unlock worktree
 * // gitx worktree move ../old ../new          - Move worktree
 */
export async function worktreeCommand(ctx) {
    const { cwd, args, options, stdout, stderr } = ctx;
    // Find .git directory
    const gitDir = path.join(cwd, '.git');
    // Handle help flag
    if (options.help || options.h) {
        stdout(getHelp());
        return;
    }
    // Get subcommand
    const subcommand = args[0];
    if (!subcommand) {
        throw new Error('Missing subcommand. Run "gitx worktree --help" for usage.');
    }
    const manager = new WorktreeManager(gitDir, cwd);
    switch (subcommand) {
        case 'add':
            await handleAdd(manager, args.slice(1), options, stdout, stderr, cwd);
            break;
        case 'list':
            await handleList(manager, args.slice(1), options, stdout);
            break;
        case 'remove':
        case 'rm':
            await handleRemove(manager, args.slice(1), options, stdout, cwd);
            break;
        case 'prune':
            await handlePrune(manager, args.slice(1), options, stdout);
            break;
        case 'lock':
            await handleLock(manager, args.slice(1), options, stdout, cwd);
            break;
        case 'unlock':
            await handleUnlock(manager, args.slice(1), options, stdout, cwd);
            break;
        case 'move':
        case 'mv':
            await handleMove(manager, args.slice(1), options, stdout, cwd);
            break;
        default:
            throw new Error(`Unknown subcommand: ${subcommand}. Run "gitx worktree --help" for usage.`);
    }
}
// ============================================================================
// Subcommand Handlers
// ============================================================================
/**
 * Handle the 'worktree add' subcommand.
 */
async function handleAdd(manager, args, options, stdout, stderr, cwd) {
    if (args.length < 1) {
        throw new Error('Usage: gitx worktree add <path> [<branch>]');
    }
    const worktreePath = path.resolve(cwd, args[0]);
    const branchOrCommit = args[1];
    const addOptions = {
        force: options.force || options.f,
        detach: options.detach,
        lock: options.lock,
        lockReason: options.lockReason || options.reason,
        dryRun: options.dryRun || options.n
    };
    // Handle -b option for creating new branch
    if (options.b) {
        addOptions.newBranch = typeof options.b === 'string' ? options.b : undefined;
        addOptions.startPoint = branchOrCommit;
    }
    else if (options.B) {
        addOptions.newBranch = typeof options.B === 'string' ? options.B : undefined;
        addOptions.startPoint = branchOrCommit;
        addOptions.force = true;
    }
    else if (branchOrCommit) {
        // Check if it looks like a branch or a commit
        if (options.detach) {
            addOptions.startPoint = branchOrCommit;
        }
        else {
            addOptions.branch = branchOrCommit;
        }
    }
    try {
        const worktree = await manager.add(worktreePath, addOptions);
        if (addOptions.dryRun) {
            stdout(`Would create worktree at ${worktree.path}`);
        }
        else {
            stdout(`Preparing worktree (new branch '${addOptions.newBranch ?? worktree.branch ?? 'detached HEAD'}')`);
            stdout(`HEAD is now at ${worktree.head.substring(0, 7)}`);
        }
    }
    catch (e) {
        if (e instanceof WorktreeError) {
            throw new Error(e.message);
        }
        throw e;
    }
}
/**
 * Handle the 'worktree list' subcommand.
 */
async function handleList(manager, args, options, stdout) {
    const worktrees = await manager.list();
    if (options.porcelain) {
        // Machine-readable output
        for (const wt of worktrees) {
            stdout(`worktree ${wt.path}`);
            stdout(`HEAD ${wt.head}`);
            if (wt.branch) {
                stdout(`branch ${wt.branch}`);
            }
            else {
                stdout('detached');
            }
            if (wt.isLocked) {
                stdout(`locked${wt.lockReason ? ' ' + wt.lockReason : ''}`);
            }
            if (wt.isPrunable) {
                stdout('prunable');
            }
            stdout('');
        }
    }
    else {
        // Human-readable output
        for (const wt of worktrees) {
            let line = wt.path;
            // Add commit info
            line += `  ${wt.head.substring(0, 7)}`;
            // Add branch info
            if (wt.branch) {
                const branchName = wt.branch.replace('refs/heads/', '');
                line += ` [${branchName}]`;
            }
            else if (wt.isBare) {
                line += ' (bare)';
            }
            else {
                line += ' (detached HEAD)';
            }
            // Add status indicators
            if (wt.isLocked) {
                line += ' locked';
            }
            if (wt.isPrunable) {
                line += ' prunable';
            }
            stdout(line);
        }
    }
}
/**
 * Handle the 'worktree remove' subcommand.
 */
async function handleRemove(manager, args, options, stdout, cwd) {
    if (args.length < 1) {
        throw new Error('Usage: gitx worktree remove <path>');
    }
    const worktreePath = path.resolve(cwd, args[0]);
    const removeOptions = {
        force: options.force || options.f,
        dryRun: options.dryRun || options.n
    };
    try {
        await manager.remove(worktreePath, removeOptions);
        if (removeOptions.dryRun) {
            stdout(`Would remove worktree at ${worktreePath}`);
        }
        else {
            stdout(`Worktree removed: ${worktreePath}`);
        }
    }
    catch (e) {
        if (e instanceof WorktreeError) {
            throw new Error(e.message);
        }
        throw e;
    }
}
/**
 * Handle the 'worktree prune' subcommand.
 */
async function handlePrune(manager, args, options, stdout) {
    const pruneOptions = {
        force: options.force || options.f,
        dryRun: options.dryRun || options.n,
        expire: options.expire
    };
    const pruned = await manager.prune(pruneOptions);
    if (pruned.length === 0) {
        if (options.verbose || options.v) {
            stdout('Nothing to prune');
        }
    }
    else {
        for (const path of pruned) {
            if (pruneOptions.dryRun) {
                stdout(`Would prune: ${path}`);
            }
            else {
                stdout(`Pruned: ${path}`);
            }
        }
    }
}
/**
 * Handle the 'worktree lock' subcommand.
 */
async function handleLock(manager, args, options, stdout, cwd) {
    if (args.length < 1) {
        throw new Error('Usage: gitx worktree lock <path> [--reason <reason>]');
    }
    const worktreePath = path.resolve(cwd, args[0]);
    const lockOptions = {
        reason: options.reason
    };
    try {
        await manager.lock(worktreePath, lockOptions);
        stdout(`Worktree locked: ${worktreePath}`);
    }
    catch (e) {
        if (e instanceof WorktreeError) {
            throw new Error(e.message);
        }
        throw e;
    }
}
/**
 * Handle the 'worktree unlock' subcommand.
 */
async function handleUnlock(manager, args, options, stdout, cwd) {
    if (args.length < 1) {
        throw new Error('Usage: gitx worktree unlock <path>');
    }
    const worktreePath = path.resolve(cwd, args[0]);
    try {
        await manager.unlock(worktreePath);
        stdout(`Worktree unlocked: ${worktreePath}`);
    }
    catch (e) {
        if (e instanceof WorktreeError) {
            throw new Error(e.message);
        }
        throw e;
    }
}
/**
 * Handle the 'worktree move' subcommand.
 */
async function handleMove(manager, args, options, stdout, cwd) {
    if (args.length < 2) {
        throw new Error('Usage: gitx worktree move <path> <new-path>');
    }
    const worktreePath = path.resolve(cwd, args[0]);
    const newPath = path.resolve(cwd, args[1]);
    const moveOptions = {
        force: options.force || options.f,
        dryRun: options.dryRun || options.n
    };
    try {
        const worktree = await manager.move(worktreePath, newPath, moveOptions);
        if (moveOptions.dryRun) {
            stdout(`Would move worktree from ${worktreePath} to ${newPath}`);
        }
        else {
            stdout(`Worktree moved to: ${worktree.path}`);
        }
    }
    catch (e) {
        if (e instanceof WorktreeError) {
            throw new Error(e.message);
        }
        throw e;
    }
}
// ============================================================================
// Help Text
// ============================================================================
/**
 * Get the help text for the worktree command.
 */
function getHelp() {
    return `gitx worktree - Manage multiple working trees

Usage: gitx worktree <subcommand> [options] [args...]

Subcommands:
  add <path> [<branch>]     Create a new worktree
  list                       List all worktrees
  remove <path>              Remove a worktree
  prune                      Prune stale worktree metadata
  lock <path>                Lock a worktree (prevents pruning)
  unlock <path>              Unlock a worktree
  move <path> <new-path>     Move a worktree to a new location

Options for 'add':
  -b <branch>        Create a new branch starting at <branch>
  -B <branch>        Like -b but force creation (reset if exists)
  --detach           Create worktree with detached HEAD
  --lock             Lock the worktree after creation
  --reason <text>    Reason for locking
  -f, --force        Force operation

Options for 'list':
  --porcelain        Machine-readable output
  -v, --verbose      Verbose output

Options for 'remove':
  -f, --force        Force removal even with uncommitted changes

Options for 'prune':
  -n, --dry-run      Show what would be pruned
  -v, --verbose      Verbose output
  --expire <time>    Only prune entries older than <time>

Options for 'lock':
  --reason <text>    Reason for locking

Options for 'move':
  -f, --force        Force move even if destination exists

Examples:
  gitx worktree add ../feature feature/new    Create worktree for branch
  gitx worktree add -b fix/bug ../bugfix      Create worktree with new branch
  gitx worktree list                          List all worktrees
  gitx worktree remove ../feature             Remove a worktree
  gitx worktree lock ../backup --reason USB   Lock worktree with reason
  gitx worktree prune --dry-run               Show what would be pruned`;
}
//# sourceMappingURL=worktree.js.map