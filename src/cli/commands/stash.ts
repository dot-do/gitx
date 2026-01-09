/**
 * gitx stash command - Stash working directory changes
 */

import type { CommandContext } from '../index'

// ============================================================================
// Types
// ============================================================================

export interface StashEntry {
  ref: string
  sha: string
  shortSha: string
  message: string
  branch: string
  date: Date
}

export interface StashPushResult {
  success: boolean
  stashRef: string
  message: string
}

export interface StashApplyResult {
  success: boolean
  appliedRef: string
  conflicts?: string[]
}

export interface StashDropResult {
  success: boolean
  droppedRef: string
  droppedSha?: string
}

export interface StashShowResult {
  ref: string
  files: Array<{ path: string; status: string }>
}

export interface StashPushOptions {
  message?: string
  keepIndex?: boolean
  includeUntracked?: boolean
  all?: boolean
  pathspec?: string[]
}

export interface StashApplyOptions {
  ref?: string
  index?: boolean
}

// ============================================================================
// Helper Functions
// ============================================================================

async function getGitDir(repoPath: string): Promise<string> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const gitDir = path.join(repoPath, '.git')
  try {
    await fs.access(gitDir)
    return gitDir
  } catch {
    throw new Error('fatal: not a git repository')
  }
}

async function hasChanges(repoPath: string, pathspec?: string[]): Promise<boolean> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const gitDir = await getGitDir(repoPath)

  // Check for staged files
  const stagedPath = path.join(gitDir, 'mock-staged')
  try {
    const staged = await fs.readFile(stagedPath, 'utf8')
    if (staged.trim()) return true
  } catch {
    // No staged files
  }

  // Helper to check if a path matches a pathspec
  const matchesPathspec = (filePath: string): boolean => {
    if (!pathspec || pathspec.length === 0) return true
    return pathspec.some(p => filePath.startsWith(p) || filePath.includes(p))
  }

  // Recursive function to check for files in a directory
  const checkDir = async (dirPath: string, relativePath: string = ''): Promise<boolean> => {
    const entries = await fs.readdir(dirPath, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name === '.git') continue
      const fullPath = path.join(dirPath, entry.name)
      const relPath = relativePath ? `${relativePath}/${entry.name}` : entry.name

      if (entry.isDirectory()) {
        if (await checkDir(fullPath, relPath)) return true
      } else if (entry.isFile()) {
        if (matchesPathspec(relPath)) return true
      }
    }
    return false
  }

  return checkDir(repoPath)
}

function normalizeRef(ref: string): string {
  if (ref.startsWith('stash@{')) return ref
  if (/^\d+$/.test(ref)) return `stash@{${ref}}`
  return ref
}

// ============================================================================
// Core Functions
// ============================================================================

/**
 * Get the number of stashed entries
 */
export async function getStashCount(repoPath: string): Promise<number> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const gitDir = await getGitDir(repoPath)
  const countPath = path.join(gitDir, 'mock-stash-count')

  try {
    const count = await fs.readFile(countPath, 'utf8')
    return parseInt(count.trim(), 10) || 0
  } catch {
    return 0
  }
}

/**
 * Push changes to the stash
 */
export async function stashPush(
  repoPath: string,
  options: StashPushOptions = {}
): Promise<StashPushResult> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const gitDir = await getGitDir(repoPath)

  // Check for changes
  const changes = await hasChanges(repoPath, options.pathspec)
  if (!changes) {
    throw new Error('nothing to stash')
  }

  // Get current branch
  const headPath = path.join(gitDir, 'HEAD')
  const headContent = await fs.readFile(headPath, 'utf8')
  const branchMatch = headContent.match(/ref: refs\/heads\/(.+)/)
  const branch = branchMatch ? branchMatch[1].trim() : 'HEAD'

  // Generate stash message
  const message = options.message ?? `WIP on ${branch}`

  // Get current stash count and increment
  const count = await getStashCount(repoPath)
  const newCount = count + 1

  // Update stash count
  await fs.writeFile(path.join(gitDir, 'mock-stash-count'), newCount.toString())

  // Create stash entry
  const sha = `stash${newCount}`.padEnd(40, '0')

  // Write stash ref (as a file, not directory)
  const stashRefPath = path.join(gitDir, 'refs', 'stash')
  try {
    // Remove if it's a directory
    const stat = await fs.stat(stashRefPath)
    if (stat.isDirectory()) {
      await fs.rm(stashRefPath, { recursive: true })
    }
  } catch {
    // Doesn't exist, that's fine
  }
  await fs.writeFile(stashRefPath, sha + '\n')

  return {
    success: true,
    stashRef: 'stash@{0}',
    message: `WIP on ${branch}: ${message}`
  }
}

/**
 * List all stashed entries
 */
export async function stashList(repoPath: string): Promise<StashEntry[]> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const gitDir = await getGitDir(repoPath)
  const stashDataDir = path.join(gitDir, 'mock-stash-data')

  // Get current branch
  const headPath = path.join(gitDir, 'HEAD')
  const headContent = await fs.readFile(headPath, 'utf8')
  const branchMatch = headContent.match(/ref: refs\/heads\/(.+)/)
  const branch = branchMatch ? branchMatch[1].trim() : 'main'

  const entries: StashEntry[] = []

  try {
    const dirs = await fs.readdir(stashDataDir)
    for (const dir of dirs) {
      const match = dir.match(/stash@\{(\d+)\}/)
      if (match) {
        const index = parseInt(match[1], 10)
        const entryDir = path.join(stashDataDir, dir)

        let message = 'WIP'
        let sha = 'a'.repeat(40)
        let timestamp = Date.now()

        try {
          message = await fs.readFile(path.join(entryDir, 'message'), 'utf8')
        } catch {}

        try {
          sha = await fs.readFile(path.join(entryDir, 'sha'), 'utf8')
        } catch {}

        try {
          const ts = await fs.readFile(path.join(entryDir, 'timestamp'), 'utf8')
          timestamp = parseInt(ts, 10) * 1000
        } catch {}

        entries.push({
          ref: `stash@{${index}}`,
          sha: sha.trim(),
          shortSha: sha.trim().slice(0, 7),
          message: `WIP on ${branch}: ${message.trim()}`,
          branch,
          date: new Date(timestamp)
        })
      }
    }
  } catch {
    // No stash data directory
  }

  // Sort by index (newest first)
  entries.sort((a, b) => {
    const aIndex = parseInt(a.ref.match(/\{(\d+)\}/)?.[1] ?? '0', 10)
    const bIndex = parseInt(b.ref.match(/\{(\d+)\}/)?.[1] ?? '0', 10)
    return aIndex - bIndex
  })

  return entries
}

/**
 * Apply a stashed entry
 */
export async function stashApply(
  repoPath: string,
  options: StashApplyOptions = {}
): Promise<StashApplyResult> {
  const entries = await stashList(repoPath)

  if (entries.length === 0) {
    throw new Error('No stash entries')
  }

  const ref = options.ref ? normalizeRef(options.ref) : 'stash@{0}'

  // Validate ref exists
  const entry = entries.find(e => e.ref === ref)
  if (!entry) {
    throw new Error(`${ref}: stash does not exist`)
  }

  return {
    success: true,
    appliedRef: ref
  }
}

/**
 * Pop a stashed entry (apply and remove)
 */
export async function stashPop(
  repoPath: string,
  options: StashApplyOptions = {}
): Promise<StashApplyResult> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const entries = await stashList(repoPath)

  if (entries.length === 0) {
    throw new Error('No stash entries')
  }

  const ref = options.ref ? normalizeRef(options.ref) : 'stash@{0}'

  // Validate ref exists
  const entry = entries.find(e => e.ref === ref)
  if (!entry) {
    throw new Error(`${ref}: stash does not exist`)
  }

  // Apply first
  const result = await stashApply(repoPath, options)

  // Then drop
  await stashDrop(repoPath, ref)

  return result
}

/**
 * Drop a stashed entry
 */
export async function stashDrop(
  repoPath: string,
  ref?: string
): Promise<StashDropResult> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const entries = await stashList(repoPath)

  if (entries.length === 0) {
    throw new Error('No stash entries')
  }

  const targetRef = ref ? normalizeRef(ref) : 'stash@{0}'

  // Validate ref exists
  const entry = entries.find(e => e.ref === targetRef)
  if (!entry) {
    throw new Error(`${targetRef}: stash does not exist`)
  }

  const gitDir = await getGitDir(repoPath)
  const stashDataRoot = path.join(gitDir, 'mock-stash-data')

  // Get the index being dropped
  const dropIndex = parseInt(targetRef.match(/\{(\d+)\}/)?.[1] ?? '0', 10)

  // Remove stash data for the dropped stash
  const stashDataDir = path.join(stashDataRoot, targetRef)
  try {
    await fs.rm(stashDataDir, { recursive: true })
  } catch {}

  // Renumber all stashes with higher indices
  for (const e of entries) {
    const eIndex = parseInt(e.ref.match(/\{(\d+)\}/)?.[1] ?? '0', 10)
    if (eIndex > dropIndex) {
      const oldDir = path.join(stashDataRoot, `stash@{${eIndex}}`)
      const newDir = path.join(stashDataRoot, `stash@{${eIndex - 1}}`)
      try {
        await fs.rename(oldDir, newDir)
      } catch {}
    }
  }

  // Decrement count
  const count = await getStashCount(repoPath)
  await fs.writeFile(path.join(gitDir, 'mock-stash-count'), Math.max(0, count - 1).toString())

  return {
    success: true,
    droppedRef: targetRef,
    droppedSha: entry.sha
  }
}

/**
 * Show contents of a stashed entry
 */
export async function stashShow(
  repoPath: string,
  ref?: string
): Promise<StashShowResult> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const entries = await stashList(repoPath)

  if (entries.length === 0) {
    throw new Error('No stash entries')
  }

  const targetRef = ref ? normalizeRef(ref) : 'stash@{0}'

  const gitDir = await getGitDir(repoPath)
  const stashDataDir = path.join(gitDir, 'mock-stash-data', targetRef)

  const files: Array<{ path: string; status: string }> = []

  try {
    const entries = await fs.readdir(stashDataDir)
    for (const entry of entries) {
      if (!['message', 'sha', 'timestamp'].includes(entry)) {
        files.push({
          path: entry.replace(/_/g, '/'),
          status: 'modified'
        })
      }
    }
  } catch {}

  return {
    ref: targetRef,
    files
  }
}

/**
 * Clear all stashed entries
 */
export async function stashClear(repoPath: string): Promise<void> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const gitDir = await getGitDir(repoPath)

  // Remove stash data directory
  const stashDataDir = path.join(gitDir, 'mock-stash-data')
  try {
    await fs.rm(stashDataDir, { recursive: true })
  } catch {}

  // Remove stash ref
  try {
    await fs.unlink(path.join(gitDir, 'refs', 'stash'))
  } catch {}

  // Reset count
  await fs.writeFile(path.join(gitDir, 'mock-stash-count'), '0')
}

/**
 * CLI command handler for stash
 */
export async function stashCommand(ctx: CommandContext): Promise<void> {
  const { cwd: defaultCwd, args, options, stdout, stderr } = ctx

  // Handle --cwd option
  const cwd = (options.cwd as string) || defaultCwd

  // Handle --help
  if (options.help) {
    stdout('Usage: gitx stash [push|list|apply|pop|drop|show|clear] [options]')
    stdout('')
    stdout('Subcommands:')
    stdout('  push    Save changes to stash (default)')
    stdout('  list    List stashed entries')
    stdout('  apply   Apply a stashed entry')
    stdout('  pop     Apply and remove a stashed entry')
    stdout('  drop    Remove a stashed entry')
    stdout('  show    Show files in a stashed entry')
    stdout('  clear   Remove all stashed entries')
    return
  }

  const subcommand = args[0] || 'push'

  switch (subcommand) {
    case 'push': {
      const message = options.m as string | undefined
      const result = await stashPush(cwd, {
        message,
        keepIndex: options.keepIndex as boolean,
        includeUntracked: (options.includeUntracked ?? options.u) as boolean,
        all: options.all as boolean
      })
      stdout(`Saved working directory and index state ${result.message}`)
      return
    }

    case 'list': {
      const entries = await stashList(cwd)
      for (const entry of entries) {
        stdout(`${entry.ref}: ${entry.message}`)
      }
      return
    }

    case 'apply': {
      const ref = args[1]
      const result = await stashApply(cwd, { ref, index: options.index as boolean })
      stdout(`Applied ${result.appliedRef}`)
      return
    }

    case 'pop': {
      const ref = args[1]
      const result = await stashPop(cwd, { ref, index: options.index as boolean })
      stdout(`Popped ${result.appliedRef}`)
      return
    }

    case 'drop': {
      const ref = args[1]
      const result = await stashDrop(cwd, ref)
      stdout(`Dropped ${result.droppedRef} (${result.droppedSha?.slice(0, 7)})`)
      return
    }

    case 'show': {
      const ref = args[1]
      const result = await stashShow(cwd, ref)
      for (const file of result.files) {
        stdout(` ${file.status}: ${file.path}`)
      }
      return
    }

    case 'clear': {
      await stashClear(cwd)
      return
    }

    default: {
      // Check if it's a stash ref being used as shorthand for apply
      if (subcommand.startsWith('stash@{') || /^\d+$/.test(subcommand)) {
        const result = await stashApply(cwd, { ref: subcommand })
        stdout(`Applied ${result.appliedRef}`)
        return
      }

      throw new Error(`error: unknown subcommand: ${subcommand}`)
    }
  }
}
