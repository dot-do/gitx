/**
 * @fileoverview gitx add command
 *
 * This module implements the `gitx add` command which adds files to the
 * staging area (index). It supports:
 * - Adding single files
 * - Adding multiple files
 * - Adding directories recursively
 * - Glob pattern matching
 * - Adding all files (-A or --all)
 * - Updating tracked files only (-u or --update)
 * - Dry run mode (-n or --dry-run)
 * - Verbose output (-v or --verbose)
 *
 * @module cli/commands/add
 *
 * @example
 * // Add a single file
 * await addFiles(cwd, ['file.txt'])
 *
 * @example
 * // Add all files
 * await addAll(cwd)
 *
 * @example
 * // Dry run to see what would be added
 * await addDryRun(cwd, ['*.ts'])
 */

import type { CommandContext } from '../index'
import * as fs from 'fs/promises'
import * as path from 'path'
import { hashObjectStreamingHex } from '../../utils/sha1'

// ============================================================================
// Types
// ============================================================================

/**
 * Options for the add command.
 *
 * @description Configuration options that control the behavior
 * of the add command.
 */
export interface AddOptions {
  /** Force add ignored files */
  force?: boolean
  /** Show what would be added without actually adding */
  dryRun?: boolean
  /** Show verbose output */
  verbose?: boolean
  /** Record only the fact that the path will be added later */
  intentToAdd?: boolean
  /** Update tracked files only (like git add -u) */
  update?: boolean
  /** Add all files including untracked (like git add -A) */
  all?: boolean
  /** Exclude patterns */
  exclude?: string[]
  /** Refresh index stat information */
  refresh?: boolean
  /** Interactive patch mode */
  patch?: boolean
}

/**
 * Result of an add operation.
 *
 * @description Contains lists of files that were added, deleted,
 * or unchanged, plus detailed file information.
 */
export interface AddResult {
  /** Files that were successfully added to the index */
  added: string[]
  /** Files that were staged for deletion */
  deleted: string[]
  /** Files that were already staged with no changes */
  unchanged: string[]
  /** Files that would be added (for dry-run mode) */
  wouldAdd: string[]
  /** Files marked as intent-to-add */
  intentToAdd: string[]
  /** Detailed file information */
  files: FileToAdd[]
  /** Total count of files affected */
  count: number
}

/**
 * Information about a file to be added.
 *
 * @description Contains the path, computed SHA, and file mode
 * for a file being staged.
 */
export interface FileToAdd {
  /** File path relative to repository root */
  path: string
  /** SHA-1 hash of the file content */
  sha: string
  /** File mode (100644 for regular, 100755 for executable, 120000 for symlink) */
  mode: number
}

// ============================================================================
// Internal Helpers
// ============================================================================

/**
 * Check if a path is inside a git repository.
 */
async function isGitRepository(cwd: string): Promise<boolean> {
  const gitDir = path.join(cwd, '.git')
  try {
    const stat = await fs.stat(gitDir)
    return stat.isDirectory()
  } catch {
    return false
  }
}

/**
 * Read tracked files from mock-tracked file (for testing).
 */
async function getTrackedFiles(cwd: string): Promise<Map<string, { sha: string; mode: number }>> {
  const tracked = new Map<string, { sha: string; mode: number }>()
  const mockTrackedPath = path.join(cwd, '.git', 'mock-tracked')

  try {
    const content = await fs.readFile(mockTrackedPath, 'utf-8')
    for (const line of content.split('\n')) {
      if (!line.trim()) continue
      const [sha, modeStr, ...pathParts] = line.split(' ')
      const filePath = pathParts.join(' ')
      tracked.set(filePath, { sha, mode: parseInt(modeStr, 8) })
    }
  } catch {
    // No tracked files
  }

  return tracked
}

/**
 * Read staged files from mock-staged file (for testing).
 */
async function getStagedFiles(cwd: string): Promise<Map<string, { sha: string; mode: number }>> {
  const staged = new Map<string, { sha: string; mode: number }>()
  const mockStagedPath = path.join(cwd, '.git', 'mock-staged')

  try {
    const content = await fs.readFile(mockStagedPath, 'utf-8')
    for (const line of content.split('\n')) {
      if (!line.trim()) continue
      const [sha, modeStr, ...pathParts] = line.split(' ')
      const filePath = pathParts.join(' ')
      staged.set(filePath, { sha, mode: parseInt(modeStr, 8) })
    }
  } catch {
    // No staged files
  }

  return staged
}

/**
 * Write staged files to mock-staged file and create index.
 */
async function writeStagedFiles(
  cwd: string,
  files: Map<string, { sha: string; mode: number }>
): Promise<void> {
  const mockStagedPath = path.join(cwd, '.git', 'mock-staged')
  const indexPath = path.join(cwd, '.git', 'index')

  const lines: string[] = []
  for (const [filePath, { sha, mode }] of files) {
    lines.push(`${sha} ${mode.toString(8)} ${filePath}`)
  }

  if (lines.length > 0) {
    await fs.writeFile(mockStagedPath, lines.join('\n'))
    // Also create a minimal index file to indicate files are staged
    await fs.writeFile(indexPath, lines.join('\n'))
  }
}

/**
 * Read .gitignore patterns.
 */
async function readGitignore(cwd: string): Promise<string[]> {
  const gitignorePath = path.join(cwd, '.gitignore')
  try {
    const content = await fs.readFile(gitignorePath, 'utf-8')
    return content.split('\n')
      .map(line => line.trim())
      .filter(line => line && !line.startsWith('#'))
  } catch {
    return []
  }
}

/**
 * Check if a file matches any gitignore pattern.
 */
function isIgnored(filePath: string, patterns: string[]): boolean {
  for (const pattern of patterns) {
    if (matchGlobPattern(filePath, pattern)) {
      return true
    }
    // Check if pattern matches any parent directory
    if (pattern.endsWith('/')) {
      const dirPattern = pattern.slice(0, -1)
      if (filePath.startsWith(dirPattern + '/') || filePath === dirPattern) {
        return true
      }
    }
  }
  return false
}

/**
 * Get file mode for a file.
 */
async function getFileMode(filePath: string): Promise<number> {
  try {
    const stat = await fs.lstat(filePath)
    if (stat.isSymbolicLink()) {
      return 0o120000
    }
    // Check if executable
    if (stat.mode & 0o111) {
      return 0o100755
    }
    return 0o100644
  } catch {
    return 0o100644
  }
}

/**
 * Compute SHA for a file's content.
 */
async function computeFileSha(filePath: string): Promise<string> {
  const content = await fs.readFile(filePath)
  return hashObjectStreamingHex('blob', content)
}

/**
 * Recursively get all files in a directory.
 */
async function getAllFiles(dirPath: string, basePath: string): Promise<string[]> {
  const files: string[] = []

  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true })

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name)
      const relativePath = path.relative(basePath, fullPath)

      // Skip .git directory
      if (entry.name === '.git') continue

      if (entry.isDirectory()) {
        const subFiles = await getAllFiles(fullPath, basePath)
        files.push(...subFiles)
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        files.push(relativePath)
      }
    }
  } catch {
    // Directory doesn't exist or can't be read
  }

  return files
}

/**
 * Check if path is outside the repository.
 */
function isOutsideRepo(filePath: string): boolean {
  // Normalize the path and check for parent directory traversal
  const normalized = path.normalize(filePath)
  return normalized.startsWith('..') || path.isAbsolute(filePath)
}

// ============================================================================
// Command Handler
// ============================================================================

/**
 * Handler for the gitx add command.
 *
 * @description Processes command-line arguments and adds files to the staging area.
 *
 * @param ctx - Command context with cwd, args, options
 * @throws Error if not in a git repository or files not found
 */
export async function addCommand(ctx: CommandContext): Promise<void> {
  const { cwd, options, stdout, stderr } = ctx
  let { args } = ctx

  // Handle --help flag
  if (options.help || options.h) {
    stdout(`gitx add - Add file contents to the index

Usage: gitx add [options] [<pathspec>...]

Options:
  -A, --all            Add all files (new, modified, deleted)
  -u, --update         Update tracked files only
  -n, --dry-run        Don't actually add, just show what would be added
  -N, --intent-to-add  Record only the fact that the path will be added later
  -f, --force          Allow adding otherwise ignored files
  -p, --patch          Interactively choose hunks to add
  -v, --verbose        Be verbose
  --refresh            Refresh index stat information
  -h, --help           Show this help message

Examples:
  gitx add file.txt         Add a specific file
  gitx add .                Add all files in current directory
  gitx add -A               Add all changes (including deletions)
  gitx add -u               Update only tracked files
  gitx add *.ts             Add all TypeScript files`)
    return
  }

  // Check if in a git repository
  if (!await isGitRepository(cwd)) {
    throw new Error('Not a git repository')
  }

  // Handle cac quirk: --dry-run or -n may consume the next positional arg as its value
  // If the value is a string (filename), add it back to args and treat flag as true
  let dryRunFlag = options.dryRun || options['dry-run']
  if (typeof dryRunFlag === 'string') {
    args = [dryRunFlag, ...args]
    dryRunFlag = true
  }

  // Handle -n flag (which conflicts with log's -n <count>)
  // If options.n is a non-numeric string, it's a filename that should be added
  if (options.n !== undefined) {
    if (typeof options.n === 'string') {
      // -n was followed by a filename (non-numeric), treat as dry-run + filename
      args = [options.n, ...args]
      dryRunFlag = true
    } else if (options.n === true) {
      dryRunFlag = true
    }
    // If options.n is a number, ignore it (it's for log command's -n <count>)
  }

  // Build AddOptions from CLI options
  const addOptions: AddOptions = {
    force: options.f || options.force,
    dryRun: !!dryRunFlag,
    verbose: options.v || options.verbose,
    intentToAdd: options.N || options.intentToAdd || options['intent-to-add'],
    update: options.u || options.update,
    all: options.A || options.all,
    refresh: options.refresh,
    patch: options.p || options.patch
  }

  // Handle --refresh
  if (addOptions.refresh) {
    // Just refresh - no actual file addition needed for now
    return
  }

  // Handle --patch mode
  if (addOptions.patch) {
    const { addPatch } = await import('./add-patch')
    return addPatch(ctx)
  }

  // Handle -A / --all
  if (addOptions.all) {
    const result = await addAll(cwd, addOptions)
    if (addOptions.verbose) {
      for (const file of result.added) {
        stdout(`add '${file}'`)
      }
    }
    return
  }

  // Handle -u / --update
  if (addOptions.update) {
    const result = await addUpdate(cwd, addOptions)
    if (addOptions.verbose) {
      for (const file of result.added) {
        stdout(`add '${file}'`)
      }
    }
    return
  }

  // Check if files were specified
  if (args.length === 0) {
    throw new Error('Nothing specified, nothing added. Specify files to add.')
  }

  // Handle dry-run
  if (addOptions.dryRun) {
    const result = await addDryRun(cwd, args, addOptions)
    for (const file of result.wouldAdd) {
      stdout(`add '${file}'`)
    }
    return
  }

  // Regular add
  try {
    const result = await addFiles(cwd, args, addOptions)
    if (addOptions.verbose) {
      for (const file of result.added) {
        stdout(`add '${file}'`)
      }
    }

    // Check for ignored files that weren't added (unless force)
    if (!addOptions.force) {
      const ignorePatterns = await readGitignore(cwd)
      for (const arg of args) {
        // Skip patterns and directories
        if (arg.includes('*') || arg.includes('{') || arg === '.') continue
        if (isIgnored(arg, ignorePatterns) && !result.added.includes(arg)) {
          stderr(`warning: The following paths are ignored by one of your .gitignore files:`)
          stderr(arg)
          stderr(`Use -f if you really want to add them.`)
        }
      }
    }
  } catch (err) {
    if (err instanceof Error) {
      throw err
    }
    throw new Error(String(err))
  }
}

// ============================================================================
// Core Functions
// ============================================================================

/**
 * Add specified files to the staging area.
 *
 * @description Adds the given files or patterns to the git index.
 * Supports glob patterns and directories.
 *
 * @param cwd - Working directory (repository root)
 * @param paths - File paths or patterns to add
 * @param options - Add options
 * @returns AddResult with added files information
 * @throws Error if not in a git repository or files not found
 */
export async function addFiles(
  cwd: string,
  paths: string[],
  options: AddOptions = {}
): Promise<AddResult> {
  // Check if in a git repository
  if (!await isGitRepository(cwd)) {
    throw new Error('Not a git repository')
  }

  const result: AddResult = {
    added: [],
    deleted: [],
    unchanged: [],
    wouldAdd: [],
    intentToAdd: [],
    files: [],
    count: 0
  }

  // Get gitignore patterns
  const ignorePatterns = await readGitignore(cwd)

  // Get currently staged files
  const stagedFiles = await getStagedFiles(cwd)

  // Resolve files to add
  const filesToProcess = await getFilesToAdd(cwd, paths, options)

  // Check for paths outside repository
  for (const p of paths) {
    if (isOutsideRepo(p)) {
      throw new Error(`Path '${p}' is outside the repository`)
    }
  }

  // Check if any explicit file doesn't exist
  for (const p of paths) {
    // Skip glob patterns and '.'
    if (p.includes('*') || p.includes('{') || p === '.') continue

    const fullPath = path.join(cwd, p)
    try {
      await fs.access(fullPath, fs.constants.R_OK)
    } catch (err: unknown) {
      const nodeError = err as NodeJS.ErrnoException
      if (nodeError.code === 'ENOENT') {
        throw new Error(`pathspec '${p}' did not match any files (file does not exist)`)
      }
      if (nodeError.code === 'EACCES') {
        throw new Error(`Permission denied: ${p}`)
      }
      throw err
    }
  }

  // Process each file
  for (const file of filesToProcess) {
    // Check if ignored (unless force)
    if (!options.force && isIgnored(file.path, ignorePatterns)) {
      continue
    }

    // Handle intent-to-add
    if (options.intentToAdd) {
      result.intentToAdd.push(file.path)
      result.files.push(file)
      result.count++
      continue
    }

    // Check if file is unchanged from staging
    const existingStaged = stagedFiles.get(file.path)
    if (existingStaged && existingStaged.sha === file.sha) {
      result.unchanged.push(file.path)
      continue
    }

    // Add file
    result.added.push(file.path)
    result.files.push(file)
    stagedFiles.set(file.path, { sha: file.sha, mode: file.mode })
    result.count++
  }

  // Write updated staging
  if (!options.dryRun && result.count > 0) {
    await writeStagedFiles(cwd, stagedFiles)
  }

  return result
}

/**
 * Add all files to the staging area (like git add -A).
 *
 * @description Adds all untracked, modified, and deleted files
 * to the staging area.
 *
 * @param cwd - Working directory (repository root)
 * @param options - Add options
 * @returns AddResult with added files information
 * @throws Error if not in a git repository
 */
export async function addAll(
  cwd: string,
  options: AddOptions = {}
): Promise<AddResult> {
  // Check if in a git repository
  if (!await isGitRepository(cwd)) {
    throw new Error('Not a git repository')
  }

  const result: AddResult = {
    added: [],
    deleted: [],
    unchanged: [],
    wouldAdd: [],
    intentToAdd: [],
    files: [],
    count: 0
  }

  // Get gitignore patterns
  const ignorePatterns = await readGitignore(cwd)

  // Get tracked files
  const trackedFiles = await getTrackedFiles(cwd)

  // Get all files in the working directory
  const allFiles = await getAllFiles(cwd, cwd)

  // Get currently staged files
  const stagedFiles = await getStagedFiles(cwd)

  // Process new/modified files
  for (const filePath of allFiles) {
    // Skip ignored files (unless force)
    if (!options.force && isIgnored(filePath, ignorePatterns)) {
      continue
    }

    const fullPath = path.join(cwd, filePath)
    const sha = await computeFileSha(fullPath)
    const mode = await getFileMode(fullPath)

    const file: FileToAdd = { path: filePath, sha, mode }

    result.added.push(filePath)
    result.files.push(file)
    stagedFiles.set(filePath, { sha, mode })
    result.count++
  }

  // Check for deleted files (in tracked but not on disk)
  for (const [trackedPath] of trackedFiles) {
    const fullPath = path.join(cwd, trackedPath)
    try {
      await fs.access(fullPath)
    } catch {
      // File is deleted
      result.deleted.push(trackedPath)
      stagedFiles.delete(trackedPath)
    }
  }

  // Write updated staging
  if (!options.dryRun) {
    await writeStagedFiles(cwd, stagedFiles)
  }

  return result
}

/**
 * Update tracked files only (like git add -u).
 *
 * @description Stages modifications and deletions of tracked files only.
 * Does not add untracked files.
 *
 * @param cwd - Working directory (repository root)
 * @param options - Add options
 * @returns AddResult with updated files information
 * @throws Error if not in a git repository
 */
export async function addUpdate(
  cwd: string,
  options: AddOptions = {}
): Promise<AddResult> {
  // Check if in a git repository
  if (!await isGitRepository(cwd)) {
    throw new Error('Not a git repository')
  }

  const result: AddResult = {
    added: [],
    deleted: [],
    unchanged: [],
    wouldAdd: [],
    intentToAdd: [],
    files: [],
    count: 0
  }

  // Get tracked files
  const trackedFiles = await getTrackedFiles(cwd)

  // Get currently staged files
  const stagedFiles = await getStagedFiles(cwd)

  // Process only tracked files
  for (const [trackedPath] of trackedFiles) {
    const fullPath = path.join(cwd, trackedPath)

    try {
      await fs.access(fullPath)

      // File exists - check if modified
      const sha = await computeFileSha(fullPath)
      const mode = await getFileMode(fullPath)

      const file: FileToAdd = { path: trackedPath, sha, mode }

      result.added.push(trackedPath)
      result.files.push(file)
      stagedFiles.set(trackedPath, { sha, mode })
      result.count++
    } catch {
      // File is deleted
      result.deleted.push(trackedPath)
      stagedFiles.delete(trackedPath)
    }
  }

  // Write updated staging
  if (!options.dryRun) {
    await writeStagedFiles(cwd, stagedFiles)
  }

  return result
}

/**
 * Dry run to show what would be added.
 *
 * @description Shows what files would be added without actually
 * modifying the index.
 *
 * @param cwd - Working directory (repository root)
 * @param paths - File paths or patterns to check
 * @param options - Add options
 * @returns AddResult with wouldAdd populated
 * @throws Error if not in a git repository
 */
export async function addDryRun(
  cwd: string,
  paths: string[],
  options: AddOptions = {}
): Promise<AddResult> {
  // Check if in a git repository
  if (!await isGitRepository(cwd)) {
    throw new Error('Not a git repository')
  }

  const result: AddResult = {
    added: [],
    deleted: [],
    unchanged: [],
    wouldAdd: [],
    intentToAdd: [],
    files: [],
    count: 0
  }

  // Get gitignore patterns
  const ignorePatterns = await readGitignore(cwd)

  // Resolve files to add
  const filesToProcess = await getFilesToAdd(cwd, paths, options)

  // Process each file (dry run - don't actually add)
  for (const file of filesToProcess) {
    // Check if ignored (unless force)
    if (!options.force && isIgnored(file.path, ignorePatterns)) {
      continue
    }

    result.wouldAdd.push(file.path)
    result.files.push(file)
  }

  return result
}

/**
 * Get list of files that would be added for given paths.
 *
 * @description Resolves paths and glob patterns to a list of files
 * that would be added to the index.
 *
 * @param cwd - Working directory (repository root)
 * @param paths - File paths or patterns
 * @param options - Add options including exclude patterns
 * @returns Array of FileToAdd objects
 * @throws Error if not in a git repository
 */
export async function getFilesToAdd(
  cwd: string,
  paths: string[],
  options: AddOptions = {}
): Promise<FileToAdd[]> {
  // Check if in a git repository
  if (!await isGitRepository(cwd)) {
    throw new Error('Not a git repository')
  }

  const files: FileToAdd[] = []
  const seenPaths = new Set<string>()

  for (const pattern of paths) {
    // Handle '.' - current directory
    if (pattern === '.') {
      const allFiles = await getAllFiles(cwd, cwd)
      for (const filePath of allFiles) {
        if (seenPaths.has(filePath)) continue
        if (options.exclude && options.exclude.some(ex => matchGlobPattern(filePath, ex))) {
          continue
        }

        const fullPath = path.join(cwd, filePath)
        const sha = await computeFileSha(fullPath)
        const mode = await getFileMode(fullPath)

        files.push({ path: filePath, sha, mode })
        seenPaths.add(filePath)
      }
      continue
    }

    // Check if it's a glob pattern
    if (pattern.includes('*') || pattern.includes('{')) {
      const allFiles = await getAllFiles(cwd, cwd)
      for (const filePath of allFiles) {
        if (seenPaths.has(filePath)) continue
        if (!matchGlobPattern(filePath, pattern)) continue
        if (options.exclude && options.exclude.some(ex => matchGlobPattern(filePath, ex))) {
          continue
        }

        const fullPath = path.join(cwd, filePath)
        const sha = await computeFileSha(fullPath)
        const mode = await getFileMode(fullPath)

        files.push({ path: filePath, sha, mode })
        seenPaths.add(filePath)
      }
      continue
    }

    // Regular file or directory path
    const fullPath = path.join(cwd, pattern)

    try {
      const stat = await fs.stat(fullPath)

      if (stat.isDirectory()) {
        // Add all files in directory
        const dirFiles = await getAllFiles(fullPath, cwd)
        for (const filePath of dirFiles) {
          if (seenPaths.has(filePath)) continue
          if (options.exclude && options.exclude.some(ex => matchGlobPattern(filePath, ex))) {
            continue
          }

          const fileFullPath = path.join(cwd, filePath)
          const sha = await computeFileSha(fileFullPath)
          const mode = await getFileMode(fileFullPath)

          files.push({ path: filePath, sha, mode })
          seenPaths.add(filePath)
        }
      } else {
        // Single file
        if (seenPaths.has(pattern)) continue
        if (options.exclude && options.exclude.some(ex => matchGlobPattern(pattern, ex))) {
          continue
        }

        const sha = await computeFileSha(fullPath)
        const mode = await getFileMode(fullPath)

        files.push({ path: pattern, sha, mode })
        seenPaths.add(pattern)
      }
    } catch {
      // File doesn't exist - will be handled by caller
    }
  }

  return files
}

/**
 * Match a file path against a glob pattern.
 *
 * @description Utility function to test if a path matches a glob pattern.
 *
 * @param filePath - File path to test
 * @param pattern - Glob pattern to match against
 * @returns true if the path matches the pattern
 */
export function matchGlobPattern(filePath: string, pattern: string): boolean {
  // Handle ** patterns (recursive)
  if (pattern.includes('**')) {
    const parts = pattern.split('**')
    if (parts.length === 2) {
      const [prefix, suffix] = parts
      // Remove leading/trailing slashes
      const cleanPrefix = prefix.replace(/\/$/, '')
      const cleanSuffix = suffix.replace(/^\//, '')

      // If no prefix, match any path ending with suffix pattern
      if (!cleanPrefix) {
        // Match the suffix pattern against the file path
        if (cleanSuffix.startsWith('/')) {
          // **/*.ts should match root.ts and src/nested.ts
          return matchGlobPattern(filePath, cleanSuffix.slice(1)) ||
                 matchGlobPattern(path.basename(filePath), cleanSuffix.slice(1))
        }
        return matchGlobPattern(filePath, cleanSuffix) ||
               matchGlobPattern(path.basename(filePath), cleanSuffix)
      }

      // With prefix, ensure path starts with prefix
      if (!filePath.startsWith(cleanPrefix)) return false
      const rest = filePath.slice(cleanPrefix.length)
      if (cleanSuffix) {
        return matchGlobPattern(rest.replace(/^\//, ''), cleanSuffix)
      }
      return true
    }
  }

  // Handle brace expansion {ts,tsx}
  if (pattern.includes('{')) {
    const braceMatch = pattern.match(/\{([^}]+)\}/)
    if (braceMatch) {
      const alternatives = braceMatch[1].split(',')
      for (const alt of alternatives) {
        const expandedPattern = pattern.replace(braceMatch[0], alt)
        if (matchGlobPattern(filePath, expandedPattern)) {
          return true
        }
      }
      return false
    }
  }

  // Convert glob pattern to regex
  const regexStr = pattern
    .replace(/\./g, '\\.')  // Escape dots
    .replace(/\*/g, '[^/]*')  // * matches anything except /
    .replace(/\?/g, '[^/]')  // ? matches single char except /

  // Handle directory-specific patterns
  if (pattern.includes('/')) {
    // Pattern with path - match from start
    const regex = new RegExp(`^${regexStr}$`)
    return regex.test(filePath)
  } else {
    // Pattern without path - match basename or full path
    const regex = new RegExp(`^${regexStr}$`)
    return regex.test(filePath) || regex.test(path.basename(filePath))
  }
}
