/**
 * @fileoverview Git Reflog Command
 *
 * This module implements the `gitx reflog` command which displays and manages
 * reference logs (reflogs). Reflogs record when the tips of branches and other
 * references were updated.
 *
 * Features include:
 * - Show reflog entries (default action)
 * - Show reflog for specific ref (HEAD, branch name)
 * - Delete specific reflog entries
 * - Expire/prune old reflog entries
 *
 * @module cli/commands/reflog
 *
 * @example
 * // Show HEAD reflog
 * gitx reflog
 *
 * // Show reflog for specific branch
 * gitx reflog refs/heads/main
 *
 * // Show with limit
 * gitx reflog -n 10
 *
 * // Expire old entries
 * gitx reflog expire --expire=90.days refs/heads/main
 */

import * as fs from 'fs/promises'
import * as path from 'path'
import type { CommandContext } from '../index'

// ============================================================================
// Types
// ============================================================================

/**
 * Parsed reflog entry for display.
 */
export interface ReflogDisplayEntry {
  /** Index in the reflog (0 = most recent) */
  index: number
  /** Short SHA of the new state */
  shortSha: string
  /** Full SHA of the new state */
  sha: string
  /** Reflog selector (e.g., HEAD@{0}) */
  selector: string
  /** Action/message describing the change */
  message: string
  /** Timestamp of the change */
  timestamp: number
}

/**
 * Options for the reflog command.
 */
export interface ReflogOptions {
  /** Maximum number of entries to show */
  limit?: number
  /** Show all entries (ignore limit) */
  all?: boolean
  /** Action: 'show' (default), 'expire', 'delete' */
  action?: 'show' | 'expire' | 'delete'
  /** For expire: number of days after which to expire entries */
  expireDays?: number
  /** Dry run - show what would be done without doing it */
  dryRun?: boolean
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Check if a directory is a git repository.
 */
async function isGitRepo(cwd: string): Promise<boolean> {
  try {
    const gitDir = path.join(cwd, '.git')
    const stat = await fs.stat(gitDir)
    return stat.isDirectory()
  } catch {
    return false
  }
}

/**
 * Get the path to the reflog file for a given ref.
 */
function getReflogPath(cwd: string, refName: string): string {
  // HEAD is stored at .git/logs/HEAD
  // refs/heads/main is stored at .git/logs/refs/heads/main
  if (refName === 'HEAD') {
    return path.join(cwd, '.git', 'logs', 'HEAD')
  }
  return path.join(cwd, '.git', 'logs', ...refName.split('/'))
}

/**
 * Read reflog entries from a file.
 */
async function readReflogFile(cwd: string, refName: string): Promise<string[]> {
  const reflogPath = getReflogPath(cwd, refName)
  try {
    const content = await fs.readFile(reflogPath, 'utf8')
    return content.split('\n').filter(line => line.trim().length > 0)
  } catch (error: any) {
    if (error.code === 'ENOENT') {
      return []
    }
    throw error
  }
}

/**
 * Parse a reflog line into components.
 */
function parseReflogLine(line: string): {
  oldSha: string
  newSha: string
  author: string
  email: string
  timestamp: number
  timezone: string
  message: string
} | null {
  // Format: <old> <new> <name> <<email>> <timestamp> <tz>\t<message>
  const tabIndex = line.indexOf('\t')
  if (tabIndex === -1) {
    return null
  }

  const metadata = line.slice(0, tabIndex)
  const message = line.slice(tabIndex + 1)

  const parts = metadata.split(' ')
  if (parts.length < 5) {
    return null
  }

  const oldSha = parts[0]
  const newSha = parts[1]

  // Find email (enclosed in < >)
  const emailStartIndex = metadata.indexOf('<')
  const emailEndIndex = metadata.indexOf('>', emailStartIndex)

  if (emailStartIndex === -1 || emailEndIndex === -1) {
    return null
  }

  const email = metadata.slice(emailStartIndex + 1, emailEndIndex)
  const author = metadata.slice(newSha.length + 42, emailStartIndex).trim()

  // Parse timestamp and timezone after email
  const afterEmail = metadata.slice(emailEndIndex + 1).trim()
  const [timestampStr, timezone] = afterEmail.split(' ')
  const timestamp = parseInt(timestampStr, 10)

  if (isNaN(timestamp)) {
    return null
  }

  return { oldSha, newSha, author, email, timestamp, timezone, message }
}

/**
 * Format a relative time string.
 */
function formatRelativeTime(timestamp: number): string {
  const now = Math.floor(Date.now() / 1000)
  const diff = now - timestamp

  if (diff < 60) {
    return 'just now'
  } else if (diff < 3600) {
    const mins = Math.floor(diff / 60)
    return `${mins} minute${mins > 1 ? 's' : ''} ago`
  } else if (diff < 86400) {
    const hours = Math.floor(diff / 3600)
    return `${hours} hour${hours > 1 ? 's' : ''} ago`
  } else if (diff < 604800) {
    const days = Math.floor(diff / 86400)
    return `${days} day${days > 1 ? 's' : ''} ago`
  } else if (diff < 2592000) {
    const weeks = Math.floor(diff / 604800)
    return `${weeks} week${weeks > 1 ? 's' : ''} ago`
  } else {
    const months = Math.floor(diff / 2592000)
    return `${months} month${months > 1 ? 's' : ''} ago`
  }
}

/**
 * Resolve a ref name to its canonical form.
 */
async function resolveRefName(cwd: string, ref: string): Promise<string> {
  // Check if it's already a full ref path
  if (ref === 'HEAD' || ref.startsWith('refs/')) {
    return ref
  }

  // Try refs/heads/<ref>
  const branchReflogPath = getReflogPath(cwd, `refs/heads/${ref}`)
  try {
    await fs.stat(branchReflogPath)
    return `refs/heads/${ref}`
  } catch {
    // Not found, return as-is (might be HEAD)
    return ref
  }
}

// ============================================================================
// Reflog Command Handler
// ============================================================================

/**
 * Execute the reflog command from the CLI.
 *
 * @description Main entry point for the `gitx reflog` command. Handles
 * showing, expiring, and deleting reflog entries.
 *
 * Subcommands:
 * - `gitx reflog` or `gitx reflog show` - Display reflog entries
 * - `gitx reflog expire` - Prune old reflog entries
 * - `gitx reflog delete` - Delete specific reflog entries
 *
 * @param ctx - Command context with cwd, args, options, and output functions
 * @returns Promise that resolves when command completes
 * @throws {Error} If not in a git repository
 *
 * @example
 * // Show HEAD reflog
 * gitx reflog
 *
 * // Show branch reflog with limit
 * gitx reflog main -n 5
 *
 * // Expire old entries
 * gitx reflog expire --expire=30.days HEAD
 */
export async function reflogCommand(ctx: CommandContext): Promise<void> {
  const { cwd, args, options, stdout, stderr } = ctx

  // Check if we're in a git repo
  if (!(await isGitRepo(cwd))) {
    throw new Error('Not a git repository')
  }

  // Parse subcommand and ref from args
  let subcommand = 'show'
  let refName = 'HEAD'
  const remainingArgs = [...args]

  // Check for subcommand
  if (remainingArgs.length > 0) {
    const firstArg = remainingArgs[0]
    if (firstArg === 'show' || firstArg === 'expire' || firstArg === 'delete') {
      subcommand = firstArg
      remainingArgs.shift()
    }
  }

  // Get ref name if provided
  if (remainingArgs.length > 0) {
    refName = await resolveRefName(cwd, remainingArgs[0])
  }

  // Handle subcommands
  switch (subcommand) {
    case 'show':
      await showReflog(cwd, refName, options, stdout, stderr)
      break
    case 'expire':
      await expireReflog(cwd, refName, options, stdout, stderr)
      break
    case 'delete':
      await deleteReflogEntry(cwd, refName, options, stdout, stderr)
      break
    default:
      throw new Error(`Unknown reflog subcommand: ${subcommand}`)
  }
}

/**
 * Show reflog entries.
 */
async function showReflog(
  cwd: string,
  refName: string,
  options: Record<string, any>,
  stdout: (msg: string) => void,
  stderr: (msg: string) => void
): Promise<void> {
  const lines = await readReflogFile(cwd, refName)

  if (lines.length === 0) {
    // Check if the ref exists but has no reflog
    const refPath = path.join(cwd, '.git', refName === 'HEAD' ? 'HEAD' : refName)
    try {
      await fs.stat(refPath)
      stderr(`No reflog entries for ${refName}`)
    } catch {
      throw new Error(`Ref not found: ${refName}`)
    }
    return
  }

  // Reverse to show newest first
  const reversedLines = [...lines].reverse()

  // Apply limit
  let limit = options.n ?? options.limit ?? 10
  if (options.all) {
    limit = reversedLines.length
  }

  const displayName = refName === 'HEAD' ? 'HEAD' : refName.replace(/^refs\/heads\//, '')

  for (let i = 0; i < Math.min(limit, reversedLines.length); i++) {
    const parsed = parseReflogLine(reversedLines[i])
    if (!parsed) continue

    const shortSha = parsed.newSha.slice(0, 7)
    const selector = `${displayName}@{${i}}`

    // Format output similar to git reflog
    stdout(`${shortSha} ${selector}: ${parsed.message}`)
  }
}

/**
 * Expire old reflog entries.
 */
async function expireReflog(
  cwd: string,
  refName: string,
  options: Record<string, any>,
  stdout: (msg: string) => void,
  stderr: (msg: string) => void
): Promise<void> {
  const lines = await readReflogFile(cwd, refName)

  if (lines.length === 0) {
    stdout('No reflog entries to expire')
    return
  }

  // Default: expire entries older than 90 days
  let expireSeconds = 90 * 24 * 60 * 60
  if (options.expire) {
    // Parse expire option (e.g., "30.days", "90" for days)
    const expireStr = String(options.expire)
    const match = expireStr.match(/^(\d+)(\.days)?$/)
    if (match) {
      expireSeconds = parseInt(match[1], 10) * 24 * 60 * 60
    }
  }

  const now = Math.floor(Date.now() / 1000)
  const cutoffTime = now - expireSeconds

  const keptLines: string[] = []
  let removedCount = 0

  for (const line of lines) {
    const parsed = parseReflogLine(line)
    if (!parsed) {
      keptLines.push(line)
      continue
    }

    if (parsed.timestamp >= cutoffTime) {
      keptLines.push(line)
    } else {
      removedCount++
    }
  }

  if (removedCount === 0) {
    stdout('No reflog entries expired')
    return
  }

  if (options.dryRun) {
    stdout(`Would expire ${removedCount} reflog entries (dry-run)`)
    return
  }

  // Write back the kept lines
  const reflogPath = getReflogPath(cwd, refName)
  await fs.writeFile(reflogPath, keptLines.join('\n') + (keptLines.length > 0 ? '\n' : ''))

  stdout(`Expired ${removedCount} reflog entries`)
}

/**
 * Delete a specific reflog entry.
 */
async function deleteReflogEntry(
  cwd: string,
  refName: string,
  options: Record<string, any>,
  stdout: (msg: string) => void,
  stderr: (msg: string) => void
): Promise<void> {
  // For now, we only support deleting the entire reflog
  const reflogPath = getReflogPath(cwd, refName)

  try {
    await fs.stat(reflogPath)
  } catch {
    throw new Error(`Reflog not found: ${refName}`)
  }

  if (options.dryRun) {
    stdout(`Would delete reflog for ${refName} (dry-run)`)
    return
  }

  await fs.unlink(reflogPath)
  stdout(`Deleted reflog for ${refName}`)
}

/**
 * List all refs that have reflogs.
 */
export async function listReflogs(cwd: string): Promise<string[]> {
  const logsDir = path.join(cwd, '.git', 'logs')
  const reflogs: string[] = []

  async function scanDir(dir: string, prefix: string): Promise<void> {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true })

      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name)
        const refPath = prefix ? `${prefix}/${entry.name}` : entry.name

        if (entry.isDirectory()) {
          await scanDir(fullPath, refPath)
        } else if (entry.isFile()) {
          reflogs.push(refPath)
        }
      }
    } catch {
      // Directory doesn't exist or can't be read
    }
  }

  await scanDir(logsDir, '')

  return reflogs
}

/**
 * Append a reflog entry for a ref update.
 */
export async function appendReflogEntry(
  cwd: string,
  refName: string,
  oldSha: string,
  newSha: string,
  author: { name: string; email: string },
  message: string
): Promise<void> {
  const reflogPath = getReflogPath(cwd, refName)
  const timestamp = Math.floor(Date.now() / 1000)
  const timezone = formatTimezone(new Date().getTimezoneOffset())

  const line = `${oldSha} ${newSha} ${author.name} <${author.email}> ${timestamp} ${timezone}\t${message}\n`

  // Ensure directory exists
  await fs.mkdir(path.dirname(reflogPath), { recursive: true })

  // Append to file
  await fs.appendFile(reflogPath, line)
}

/**
 * Format timezone offset as +/-HHMM.
 */
function formatTimezone(offsetMinutes: number): string {
  const sign = offsetMinutes <= 0 ? '+' : '-'
  const absOffset = Math.abs(offsetMinutes)
  const hours = String(Math.floor(absOffset / 60)).padStart(2, '0')
  const mins = String(absOffset % 60).padStart(2, '0')
  return `${sign}${hours}${mins}`
}
