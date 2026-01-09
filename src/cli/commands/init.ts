/**
 * @fileoverview gitx init command
 *
 * This module implements the `gitx init` command which initializes
 * a new git repository. It supports:
 * - Creating a new repository in a directory
 * - Creating bare repositories (--bare)
 * - Specifying initial branch name (--initial-branch / -b)
 * - Using custom templates (--template)
 * - Shared repository modes (--shared)
 * - Separate git directory (--separate-git-dir)
 * - Quiet mode (--quiet / -q)
 *
 * @module cli/commands/init
 *
 * @example
 * // Initialize a repository in current directory
 * await initRepository(cwd)
 *
 * @example
 * // Initialize a bare repository
 * await initBare('/path/to/repo.git')
 *
 * @example
 * // Initialize with custom branch name
 * await initRepository(cwd, { initialBranch: 'develop' })
 */

import * as fs from 'fs/promises'
import * as path from 'path'
import type { CommandContext } from '../index'

// ============================================================================
// Types
// ============================================================================

/**
 * Options for the init command.
 *
 * @description Configuration options that control the behavior
 * of the init command.
 */
export interface InitOptions {
  /** Create a bare repository */
  bare?: boolean
  /** Name for the initial branch */
  initialBranch?: string
  /** Shared repository mode: 'false', 'true', 'umask', 'group', 'all', or octal */
  shared?: string
  /** Suppress output messages */
  quiet?: boolean
  /** Path to template directory */
  template?: string
  /** Store git directory elsewhere */
  separateGitDir?: string
  /** Hash algorithm: 'sha1' or 'sha256' */
  objectFormat?: 'sha1' | 'sha256'
}

/**
 * Result of an init operation.
 *
 * @description Contains information about the initialized repository.
 */
export interface InitResult {
  /** Whether initialization succeeded */
  success: boolean
  /** Path to the repository working directory */
  path: string
  /** Path to the .git directory */
  gitDir: string
  /** Whether this is a bare repository */
  bare: boolean
  /** Whether an existing repository was reinitialized */
  reinitialized: boolean
  /** Shared repository mode if set */
  shared?: string
  /** Object format used */
  objectFormat?: 'sha1' | 'sha256'
}

// ============================================================================
// Constants
// ============================================================================

/**
 * Default description for new repositories
 */
const DEFAULT_DESCRIPTION = 'Unnamed repository; edit this file \'description\' to name the repository.\n'

/**
 * Default exclude patterns for info/exclude
 */
const DEFAULT_EXCLUDE = `# git ls-files --others --exclude-from=.git/info/exclude
# Lines that start with '#' are comments.
# For a project mostly in C, the following would be a good set of
# exclude patterns (uncomment them if you want to use them):
# *.[oa]
# *~
`

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Validate a branch name according to git rules.
 *
 * @param name - Branch name to validate
 * @returns true if valid, false otherwise
 */
function isValidBranchName(name: string): boolean {
  // Cannot be empty
  if (!name || name.length === 0) {
    return false
  }

  // Cannot start with a dash
  if (name.startsWith('-')) {
    return false
  }

  // Cannot contain double dots
  if (name.includes('..')) {
    return false
  }

  // Cannot end with .lock
  if (name.endsWith('.lock')) {
    return false
  }

  // Cannot contain spaces
  if (name.includes(' ')) {
    return false
  }

  // Cannot contain control characters (ASCII 0-31)
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i)
    if (code < 32) return false
  }

  // Cannot contain tilde, caret, colon, question, asterisk, open bracket, backslash
  if (/[~^:?*\[\\]/.test(name)) {
    return false
  }

  return true
}

/**
 * Check if a path exists
 */
async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

/**
 * Check if a path is a file
 */
async function isFile(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath)
    return stat.isFile()
  } catch {
    return false
  }
}

/**
 * Check if a path is inside .git directory
 */
function isInsideGitDir(targetPath: string): boolean {
  const parts = targetPath.split(path.sep)
  return parts.includes('.git')
}

/**
 * Copy template directory contents recursively
 */
async function copyTemplateDir(src: string, dest: string): Promise<void> {
  try {
    const entries = await fs.readdir(src, { withFileTypes: true })

    for (const entry of entries) {
      const srcPath = path.join(src, entry.name)
      const destPath = path.join(dest, entry.name)

      if (entry.isDirectory()) {
        await fs.mkdir(destPath, { recursive: true })
        await copyTemplateDir(srcPath, destPath)
      } else if (entry.isFile()) {
        await fs.copyFile(srcPath, destPath)
      }
    }
  } catch {
    // Template directory might not exist, that's ok
  }
}

/**
 * Generate config file content
 */
function generateConfigContent(options: {
  bare: boolean
  shared?: string
  objectFormat?: 'sha1' | 'sha256'
}): string {
  let config = '[core]\n'
  config += '\trepositoryformatversion = 0\n'
  config += '\tfilemode = true\n'
  config += `\tbare = ${options.bare}\n`

  if (options.shared && options.shared !== 'false') {
    config += `\tsharedRepository = ${options.shared}\n`
  }

  if (options.objectFormat && options.objectFormat !== 'sha1') {
    config += `[extensions]\n`
    config += `\tobjectFormat = ${options.objectFormat}\n`
  }

  return config
}

// ============================================================================
// Core Functions
// ============================================================================

/**
 * Get the initial branch name to use.
 *
 * @param branchName - Optional branch name override
 * @returns The branch name to use for initial HEAD
 *
 * @throws {Error} If the branch name is invalid
 */
export function createInitialBranch(branchName?: string): string {
  // Default to 'main' if no branch name provided (undefined or null)
  // But if an empty string is explicitly provided, that's an error
  const name = branchName === undefined || branchName === null ? 'main' : branchName

  // Validate the branch name
  if (!isValidBranchName(name)) {
    throw new Error(`Invalid branch name: '${name}'`)
  }

  return name
}

/**
 * Initialize a new git repository.
 *
 * @param repoPath - Path where the repository should be created
 * @param options - Init options
 * @returns Result of the init operation
 *
 * @throws {Error} If the path is a file
 * @throws {Error} If the path is inside a .git directory
 * @throws {Error} If the initial branch name is invalid
 */
export async function initRepository(
  repoPath: string,
  options: InitOptions = {}
): Promise<InitResult> {
  // Resolve to absolute path
  const absolutePath = path.resolve(repoPath)

  // Check if path is a file
  if (await isFile(absolutePath)) {
    throw new Error(`'${absolutePath}' is not a directory`)
  }

  // Check if trying to init inside .git directory
  if (isInsideGitDir(absolutePath)) {
    throw new Error(`Cannot initialize repository inside .git directory`)
  }

  // Validate initial branch name if provided
  if (options.initialBranch !== undefined) {
    createInitialBranch(options.initialBranch) // This will throw if invalid
  }

  // Determine the git directory path
  let gitDir: string
  const useSeparateGitDir = options.separateGitDir !== undefined

  if (useSeparateGitDir) {
    gitDir = path.resolve(options.separateGitDir!)
  } else {
    gitDir = path.join(absolutePath, '.git')
  }

  // Check if this is a reinit
  const reinitialized = await pathExists(gitDir)

  // Create the repository directory if it doesn't exist
  await fs.mkdir(absolutePath, { recursive: true })

  // Create the git directory structure
  if (useSeparateGitDir) {
    // Create the separate git directory
    await fs.mkdir(gitDir, { recursive: true })
    // Create .git file pointing to the separate directory
    await fs.writeFile(path.join(absolutePath, '.git'), `gitdir: ${gitDir}\n`)
  } else {
    await fs.mkdir(gitDir, { recursive: true })
  }

  // Create standard git directory structure
  await fs.mkdir(path.join(gitDir, 'objects'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects', 'pack'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects', 'info'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'tags'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'hooks'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'info'), { recursive: true })

  // Copy template files if template directory is specified
  if (options.template) {
    await copyTemplateDir(options.template, gitDir)
  }

  // Create HEAD file (only if it doesn't exist or not reinit)
  const headPath = path.join(gitDir, 'HEAD')
  if (!reinitialized || !(await pathExists(headPath))) {
    const branchName = options.initialBranch || 'main'
    await fs.writeFile(headPath, `ref: refs/heads/${branchName}\n`)
  }

  // Create config file (preserve existing on reinit)
  const configPath = path.join(gitDir, 'config')
  if (!reinitialized) {
    const configContent = generateConfigContent({
      bare: false,
      shared: options.shared,
      objectFormat: options.objectFormat
    })
    await fs.writeFile(configPath, configContent)
  }

  // Create description file (only if it doesn't exist)
  const descPath = path.join(gitDir, 'description')
  if (!(await pathExists(descPath))) {
    await fs.writeFile(descPath, DEFAULT_DESCRIPTION)
  }

  // Create info/exclude file (only if it doesn't exist and not from template)
  const excludePath = path.join(gitDir, 'info', 'exclude')
  if (!(await pathExists(excludePath))) {
    await fs.writeFile(excludePath, DEFAULT_EXCLUDE)
  }

  return {
    success: true,
    path: absolutePath,
    gitDir,
    bare: false,
    reinitialized,
    shared: options.shared,
    objectFormat: options.objectFormat
  }
}

/**
 * Initialize a bare repository.
 *
 * @param repoPath - Path where the bare repository should be created
 * @param options - Init options (bare is always true)
 * @returns Result of the init operation
 *
 * @throws {Error} If the path is a file
 */
export async function initBare(
  repoPath: string,
  options: Omit<InitOptions, 'bare'> = {}
): Promise<InitResult> {
  // Resolve to absolute path
  const absolutePath = path.resolve(repoPath)

  // Check if path is a file
  if (await isFile(absolutePath)) {
    throw new Error(`'${absolutePath}' is not a directory`)
  }

  // Validate initial branch name if provided
  if (options.initialBranch !== undefined) {
    createInitialBranch(options.initialBranch) // This will throw if invalid
  }

  // In a bare repository, the git directory IS the repository path
  // No .git subdirectory is created
  const gitDir = absolutePath

  // Check if this is a reinit
  const reinitialized = await pathExists(path.join(gitDir, 'HEAD'))

  // Create the git directory
  await fs.mkdir(gitDir, { recursive: true })

  // Create standard git directory structure directly in the repository
  await fs.mkdir(path.join(gitDir, 'objects'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects', 'pack'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects', 'info'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'tags'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'hooks'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'info'), { recursive: true })

  // Copy template files if template directory is specified
  if (options.template) {
    await copyTemplateDir(options.template, gitDir)
  }

  // Create HEAD file
  const headPath = path.join(gitDir, 'HEAD')
  if (!reinitialized || !(await pathExists(headPath))) {
    const branchName = options.initialBranch || 'main'
    await fs.writeFile(headPath, `ref: refs/heads/${branchName}\n`)
  }

  // Create config file with bare = true
  const configPath = path.join(gitDir, 'config')
  if (!reinitialized) {
    const configContent = generateConfigContent({
      bare: true,
      shared: options.shared,
      objectFormat: options.objectFormat
    })
    await fs.writeFile(configPath, configContent)
  }

  // Create description file
  const descPath = path.join(gitDir, 'description')
  if (!(await pathExists(descPath))) {
    await fs.writeFile(descPath, DEFAULT_DESCRIPTION)
  }

  // Create info/exclude file
  const excludePath = path.join(gitDir, 'info', 'exclude')
  if (!(await pathExists(excludePath))) {
    await fs.writeFile(excludePath, DEFAULT_EXCLUDE)
  }

  return {
    success: true,
    path: absolutePath,
    gitDir,
    bare: true,
    reinitialized,
    shared: options.shared,
    objectFormat: options.objectFormat
  }
}

/**
 * CLI command handler for `gitx init`.
 *
 * @param ctx - Command context from CLI
 */
export async function initCommand(ctx: CommandContext): Promise<void> {
  const { cwd, args, options, stdout, stderr } = ctx

  // Handle --help flag
  if (options.help || options.h) {
    stdout(`gitx init

Initialize a new git repository

Usage: gitx init [options] [directory]

Options:
  --bare                    Create a bare repository
  -b, --initial-branch <n>  Use <n> as initial branch name
  --shared[=<permissions>]  Specify that the repository is shared
  --template <dir>          Directory to use as template
  --separate-git-dir <dir>  Separate git directory from working tree
  --object-format <format>  Hash algorithm (sha1 or sha256)
  -q, --quiet               Only print error and warning messages
  -h, --help                Show help`)
    return
  }

  // Parse options
  const bare = options.bare === true
  const quiet = options.quiet === true || options.q === true
  const initialBranch = (options.initialBranch || options['initial-branch'] || options.b) as string | undefined
  const template = options.template as string | undefined
  const separateGitDir = (options.separateGitDir || options['separate-git-dir']) as string | undefined
  const shared = options.shared as string | undefined
  const objectFormat = (options.objectFormat || options['object-format']) as 'sha1' | 'sha256' | undefined

  // Determine the target directory
  // First positional argument is the directory, or use cwd
  const targetDir = args.length > 0 ? path.resolve(cwd, args[0]) : cwd

  try {
    let result: InitResult

    if (bare) {
      result = await initBare(targetDir, {
        initialBranch,
        template,
        shared,
        objectFormat
      })
    } else {
      result = await initRepository(targetDir, {
        initialBranch,
        template,
        separateGitDir,
        shared,
        objectFormat
      })
    }

    // Output message (unless quiet mode)
    if (!quiet) {
      if (result.reinitialized) {
        stdout(`Reinitialized existing Git repository in ${result.gitDir}/`)
      } else if (result.bare) {
        stdout(`Initialized empty bare Git repository in ${result.path}/`)
      } else {
        stdout(`Initialized empty Git repository in ${result.gitDir}/`)
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    stderr(`fatal: ${message}`)
    throw error
  }
}
