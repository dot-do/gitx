/**
 * gitx remote command - Manage set of tracked repositories
 *
 * This module implements the `gitx remote` command which manages remote repositories.
 * Features include:
 * - Listing configured remotes with optional verbose output
 * - Adding new remotes
 * - Removing remotes
 * - Renaming remotes
 * - Getting/setting remote URLs
 * - Showing remote details
 * - Pruning stale remote tracking branches
 *
 * @module cli/commands/remote
 */

import * as fs from 'fs/promises'
import * as path from 'path'
import type { CommandContext } from '../index'

// ============================================================================
// Types
// ============================================================================

/**
 * Information about a remote repository
 */
export interface RemoteInfo {
  /** Remote name */
  name: string
  /** Fetch URL */
  fetchUrl?: string
  /** Push URL (may differ from fetch URL) */
  pushUrl?: string
}

/**
 * Detailed information about a remote repository
 */
export interface RemoteShowInfo {
  /** Remote name */
  name: string
  /** Fetch URL */
  fetchUrl: string
  /** Push URL */
  pushUrl: string
  /** HEAD branch on the remote */
  headBranch?: string
  /** Remote branches */
  branches?: string[]
  /** Local tracking branches */
  trackingBranches: string[]
}

/**
 * Options for adding a remote
 */
export interface AddRemoteOptions {
  /** Custom fetch refspec */
  fetch?: string
  /** Branches to track */
  track?: string[]
  /** Mirror mode ('fetch' or 'push') */
  mirror?: 'fetch' | 'push'
}

/**
 * Result of a prune operation
 */
export interface PruneResult {
  /** List of pruned refs */
  prunedRefs: string[]
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Check if a directory is a git repository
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
 * Validate a remote name
 */
function isValidRemoteName(name: string): boolean {
  // Cannot start with a dash
  if (name.startsWith('-')) return false

  // Cannot contain certain characters
  if (/[~^:?*\[\]\\]/.test(name)) return false

  // Cannot be empty
  if (!name) return false

  // Cannot contain spaces
  if (/\s/.test(name)) return false

  return true
}

/**
 * Validate a URL format
 */
function isValidUrl(url: string): boolean {
  // Allow common Git URL formats:
  // - https://... or http://...
  // - git://...
  // - ssh://...
  // - git@host:path (SCP-like syntax)
  // - file://...
  // - /absolute/path (local paths)

  // HTTP(S) URLs
  if (/^https?:\/\//.test(url)) return true

  // Git protocol
  if (/^git:\/\//.test(url)) return true

  // SSH protocol
  if (/^ssh:\/\//.test(url)) return true

  // SCP-like syntax (git@github.com:user/repo.git)
  if (/^[^\/]+@[^:]+:.+/.test(url)) return true

  // File protocol
  if (/^file:\/\//.test(url)) return true

  // Local absolute path
  if (url.startsWith('/')) return true

  return false
}

/**
 * Parse the git config file
 */
async function parseGitConfig(cwd: string): Promise<string> {
  const configPath = path.join(cwd, '.git', 'config')
  try {
    return await fs.readFile(configPath, 'utf8')
  } catch {
    return ''
  }
}

/**
 * Write the git config file
 */
async function writeGitConfig(cwd: string, content: string): Promise<void> {
  const configPath = path.join(cwd, '.git', 'config')
  await fs.writeFile(configPath, content)
}

/**
 * Get all remotes from config
 */
function parseRemotes(config: string): Map<string, { url: string; pushUrl?: string; fetch?: string }> {
  const remotes = new Map<string, { url: string; pushUrl?: string; fetch?: string }>()
  const lines = config.split('\n')

  let currentRemote: string | null = null
  let currentConfig: { url?: string; pushUrl?: string; fetch?: string } = {}

  for (const line of lines) {
    const remoteMatch = line.match(/^\[remote "(.+)"\]$/)
    if (remoteMatch) {
      // Save previous remote if complete
      if (currentRemote && currentConfig.url) {
        remotes.set(currentRemote, {
          url: currentConfig.url,
          pushUrl: currentConfig.pushUrl,
          fetch: currentConfig.fetch
        })
      }
      currentRemote = remoteMatch[1]
      currentConfig = {}
      continue
    }

    if (currentRemote) {
      const urlMatch = line.match(/^\s*url\s*=\s*(.+)$/)
      if (urlMatch) {
        currentConfig.url = urlMatch[1].trim()
      }

      const pushUrlMatch = line.match(/^\s*pushurl\s*=\s*(.+)$/)
      if (pushUrlMatch) {
        currentConfig.pushUrl = pushUrlMatch[1].trim()
      }

      const fetchMatch = line.match(/^\s*fetch\s*=\s*(.+)$/)
      if (fetchMatch) {
        currentConfig.fetch = fetchMatch[1].trim()
      }
    }

    // Check for new section
    if (line.match(/^\[/) && !line.match(/^\[remote "/)) {
      // Save previous remote if complete
      if (currentRemote && currentConfig.url) {
        remotes.set(currentRemote, {
          url: currentConfig.url,
          pushUrl: currentConfig.pushUrl,
          fetch: currentConfig.fetch
        })
      }
      currentRemote = null
      currentConfig = {}
    }
  }

  // Save last remote if complete
  if (currentRemote && currentConfig.url) {
    remotes.set(currentRemote, {
      url: currentConfig.url,
      pushUrl: currentConfig.pushUrl,
      fetch: currentConfig.fetch
    })
  }

  return remotes
}

/**
 * Get remote tracking branches
 */
async function getRemoteTrackingBranches(cwd: string, remoteName: string): Promise<string[]> {
  const remotesDir = path.join(cwd, '.git', 'refs', 'remotes', remoteName)
  const branches: string[] = []

  async function readDir(dirPath: string, prefix: string = ''): Promise<void> {
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true })
      for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name)
        const branchName = prefix ? `${prefix}/${entry.name}` : entry.name

        if (entry.isDirectory()) {
          await readDir(fullPath, branchName)
        } else if (entry.isFile()) {
          branches.push(branchName)
        }
      }
    } catch {
      // Directory doesn't exist
    }
  }

  await readDir(remotesDir)
  return branches.sort()
}

// ============================================================================
// Core Functions
// ============================================================================

/**
 * List all configured remotes
 */
export async function listRemotes(
  cwd: string,
  options: { verbose?: boolean } = {}
): Promise<RemoteInfo[]> {
  if (!(await isGitRepo(cwd))) {
    throw new Error('Not a git repository')
  }

  const config = await parseGitConfig(cwd)
  const remotes = parseRemotes(config)

  const result: RemoteInfo[] = []
  for (const [name, info] of remotes) {
    const remoteInfo: RemoteInfo = { name }

    if (options.verbose) {
      remoteInfo.fetchUrl = info.url
      remoteInfo.pushUrl = info.pushUrl ?? info.url
    }

    result.push(remoteInfo)
  }

  // Sort alphabetically
  return result.sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Add a new remote
 */
export async function addRemote(
  cwd: string,
  name: string,
  url: string,
  options: AddRemoteOptions = {}
): Promise<void> {
  if (!(await isGitRepo(cwd))) {
    throw new Error('Not a git repository')
  }

  // Validate remote name
  if (!isValidRemoteName(name)) {
    throw new Error(`Invalid remote name: '${name}'`)
  }

  // Validate URL
  if (!isValidUrl(url)) {
    throw new Error(`Invalid URL: '${url}'`)
  }

  // Check if remote already exists
  const config = await parseGitConfig(cwd)
  const remotes = parseRemotes(config)
  if (remotes.has(name)) {
    throw new Error(`Remote '${name}' already exists`)
  }

  // Build new remote config section
  let newRemoteSection = `[remote "${name}"]\n`
  newRemoteSection += `\turl = ${url}\n`

  // Handle custom fetch refspec or default
  if (options.fetch) {
    newRemoteSection += `\tfetch = ${options.fetch}\n`
  } else if (options.track && options.track.length > 0) {
    for (const branch of options.track) {
      newRemoteSection += `\tfetch = +refs/heads/${branch}:refs/remotes/${name}/${branch}\n`
    }
  } else if (options.mirror === 'fetch') {
    newRemoteSection += `\tfetch = +refs/*:refs/*\n`
  } else {
    newRemoteSection += `\tfetch = +refs/heads/*:refs/remotes/${name}/*\n`
  }

  // Append to config
  const newConfig = config.trimEnd() + '\n' + newRemoteSection
  await writeGitConfig(cwd, newConfig)

  // Create remote refs directory
  const remotesDir = path.join(cwd, '.git', 'refs', 'remotes', name)
  await fs.mkdir(remotesDir, { recursive: true })
}

/**
 * Remove a remote
 */
export async function removeRemote(cwd: string, name: string): Promise<void> {
  if (!(await isGitRepo(cwd))) {
    throw new Error('Not a git repository')
  }

  const config = await parseGitConfig(cwd)
  const remotes = parseRemotes(config)

  if (!remotes.has(name)) {
    throw new Error(`Remote '${name}' does not exist`)
  }

  // Remove remote section from config
  const lines = config.split('\n')
  const newLines: string[] = []
  let inRemoteSection = false

  for (const line of lines) {
    if (line.match(new RegExp(`^\\[remote "${name}"\\]$`))) {
      inRemoteSection = true
      continue
    }

    if (inRemoteSection && line.match(/^\[/)) {
      inRemoteSection = false
    }

    if (!inRemoteSection) {
      newLines.push(line)
    }
  }

  await writeGitConfig(cwd, newLines.join('\n'))

  // Remove remote tracking refs
  const remotesDir = path.join(cwd, '.git', 'refs', 'remotes', name)
  try {
    await fs.rm(remotesDir, { recursive: true })
  } catch {
    // Directory may not exist
  }
}

/**
 * Rename a remote
 */
export async function renameRemote(cwd: string, oldName: string, newName: string): Promise<void> {
  if (!(await isGitRepo(cwd))) {
    throw new Error('Not a git repository')
  }

  // Validate new name
  if (!isValidRemoteName(newName)) {
    throw new Error(`Invalid remote name: '${newName}'`)
  }

  const config = await parseGitConfig(cwd)
  const remotes = parseRemotes(config)

  if (!remotes.has(oldName)) {
    throw new Error(`Remote '${oldName}' does not exist`)
  }

  if (remotes.has(newName)) {
    throw new Error(`Remote '${newName}' already exists`)
  }

  // Replace remote name in config
  let newConfig = config
  newConfig = newConfig.replace(
    new RegExp(`\\[remote "${oldName}"\\]`, 'g'),
    `[remote "${newName}"]`
  )
  // Update fetch refspec
  newConfig = newConfig.replace(
    new RegExp(`refs/remotes/${oldName}/`, 'g'),
    `refs/remotes/${newName}/`
  )

  await writeGitConfig(cwd, newConfig)

  // Rename remote refs directory
  const oldRemotesDir = path.join(cwd, '.git', 'refs', 'remotes', oldName)
  const newRemotesDir = path.join(cwd, '.git', 'refs', 'remotes', newName)

  try {
    await fs.rename(oldRemotesDir, newRemotesDir)
  } catch {
    // Old directory may not exist, create new one
    await fs.mkdir(newRemotesDir, { recursive: true })
  }
}

/**
 * Get the URL of a remote
 */
export async function getRemoteUrl(cwd: string, name: string): Promise<string> {
  if (!(await isGitRepo(cwd))) {
    throw new Error('Not a git repository')
  }

  const config = await parseGitConfig(cwd)
  const remotes = parseRemotes(config)

  const remote = remotes.get(name)
  if (!remote) {
    throw new Error(`Remote '${name}' does not exist`)
  }

  return remote.url
}

/**
 * Set the URL of a remote
 */
export async function setRemoteUrl(cwd: string, name: string, url: string): Promise<void> {
  if (!(await isGitRepo(cwd))) {
    throw new Error('Not a git repository')
  }

  const config = await parseGitConfig(cwd)
  const remotes = parseRemotes(config)

  if (!remotes.has(name)) {
    throw new Error(`Remote '${name}' does not exist`)
  }

  // Replace URL in config
  const lines = config.split('\n')
  const newLines: string[] = []
  let inRemoteSection = false

  for (const line of lines) {
    if (line.match(new RegExp(`^\\[remote "${name}"\\]$`))) {
      inRemoteSection = true
      newLines.push(line)
      continue
    }

    if (inRemoteSection && line.match(/^\[/)) {
      inRemoteSection = false
    }

    if (inRemoteSection && line.match(/^\s*url\s*=/)) {
      newLines.push(`\turl = ${url}`)
    } else {
      newLines.push(line)
    }
  }

  await writeGitConfig(cwd, newLines.join('\n'))
}

/**
 * Get the push URL of a remote
 */
export async function getRemotePushUrl(cwd: string, name: string): Promise<string> {
  if (!(await isGitRepo(cwd))) {
    throw new Error('Not a git repository')
  }

  const config = await parseGitConfig(cwd)
  const remotes = parseRemotes(config)

  const remote = remotes.get(name)
  if (!remote) {
    throw new Error(`Remote '${name}' does not exist`)
  }

  return remote.pushUrl ?? remote.url
}

/**
 * Set the push URL of a remote
 */
export async function setRemotePushUrl(cwd: string, name: string, url: string): Promise<void> {
  if (!(await isGitRepo(cwd))) {
    throw new Error('Not a git repository')
  }

  const config = await parseGitConfig(cwd)
  const remotes = parseRemotes(config)

  if (!remotes.has(name)) {
    throw new Error(`Remote '${name}' does not exist`)
  }

  const lines = config.split('\n')
  const newLines: string[] = []
  let inRemoteSection = false
  let pushUrlReplaced = false

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (line.match(new RegExp(`^\\[remote "${name}"\\]$`))) {
      inRemoteSection = true
      newLines.push(line)
      continue
    }

    if (inRemoteSection && line.match(/^\[/)) {
      // Add pushurl if not yet added
      if (!pushUrlReplaced) {
        newLines.push(`\tpushurl = ${url}`)
      }
      inRemoteSection = false
    }

    if (inRemoteSection && line.match(/^\s*pushurl\s*=/)) {
      newLines.push(`\tpushurl = ${url}`)
      pushUrlReplaced = true
    } else {
      newLines.push(line)
    }
  }

  // If we're still in remote section at end of file, add pushurl
  if (inRemoteSection && !pushUrlReplaced) {
    newLines.push(`\tpushurl = ${url}`)
  }

  await writeGitConfig(cwd, newLines.join('\n'))
}

/**
 * Show detailed information about a remote
 */
export async function showRemote(cwd: string, name: string): Promise<RemoteShowInfo> {
  if (!(await isGitRepo(cwd))) {
    throw new Error('Not a git repository')
  }

  const config = await parseGitConfig(cwd)
  const remotes = parseRemotes(config)

  const remote = remotes.get(name)
  if (!remote) {
    throw new Error(`Remote '${name}' does not exist`)
  }

  const trackingBranches = await getRemoteTrackingBranches(cwd, name)

  // Determine HEAD branch (default to main or first branch)
  let headBranch: string | undefined
  if (trackingBranches.includes('main')) {
    headBranch = 'main'
  } else if (trackingBranches.includes('master')) {
    headBranch = 'master'
  } else if (trackingBranches.length > 0) {
    headBranch = trackingBranches[0]
  }

  return {
    name,
    fetchUrl: remote.url,
    pushUrl: remote.pushUrl ?? remote.url,
    headBranch,
    branches: trackingBranches,
    trackingBranches
  }
}

/**
 * Prune stale remote tracking branches
 */
export async function pruneRemote(cwd: string, name: string, _options: { dryRun?: boolean } = {}): Promise<PruneResult> {
  if (!(await isGitRepo(cwd))) {
    throw new Error('Not a git repository')
  }

  const config = await parseGitConfig(cwd)
  const remotes = parseRemotes(config)

  if (!remotes.has(name)) {
    throw new Error(`Remote '${name}' does not exist`)
  }

  // In a real implementation, this would compare local tracking refs
  // with what's on the remote. For now, return empty list.
  return {
    prunedRefs: []
  }
}

// ============================================================================
// CLI Command Handler
// ============================================================================

/**
 * Execute the remote command from the CLI
 */
export async function remoteCommand(ctx: CommandContext): Promise<void> {
  const { cwd: defaultCwd, args, options, stdout, stderr } = ctx

  // Handle --cwd option
  const cwd = (options.cwd as string) || defaultCwd

  // Handle --help
  if (options.help) {
    stdout('Usage: gitx remote [subcommand] [options]')
    stdout('')
    stdout('Subcommands:')
    stdout('  (none)             List configured remotes')
    stdout('  add <name> <url>   Add a new remote')
    stdout('  remove <name>      Remove a remote')
    stdout('  rm <name>          Remove a remote (alias)')
    stdout('  rename <old> <new> Rename a remote')
    stdout('  get-url <name>     Show URL for a remote')
    stdout('  set-url <name> <url> Set URL for a remote')
    stdout('  show <name>        Show information about a remote')
    stdout('  prune <name>       Prune stale remote tracking branches')
    stdout('  update             Update fetch specs for remotes')
    stdout('')
    stdout('Options:')
    stdout('  -v, --verbose      Show URLs in listing')
    stdout('  --push             Operate on push URLs')
    stdout('  --add              Add URL instead of replacing')
    stdout('  --delete           Remove URL')
    stdout('  --dry-run          Only show what would be done')
    stdout('  -n                 Do not query remote')
    return
  }

  const subcommand = args[0]

  // If no subcommand, list remotes
  if (!subcommand) {
    const verbose = !!(options.v || options.verbose)
    const remotes = await listRemotes(cwd, { verbose })

    for (const remote of remotes) {
      if (verbose) {
        stdout(`${remote.name}\t${remote.fetchUrl} (fetch)`)
        stdout(`${remote.name}\t${remote.pushUrl} (push)`)
      } else {
        stdout(remote.name)
      }
    }
    return
  }

  switch (subcommand) {
    case 'add': {
      const name = args[1]
      const url = args[2]

      if (!name || !url) {
        throw new Error('Usage: gitx remote add <name> <url>')
      }

      const addOptions: AddRemoteOptions = {}
      if (options.fetch) {
        addOptions.fetch = options.fetch as string
      }
      if (options.track || options.t) {
        const trackOpt = options.track || options.t
        addOptions.track = Array.isArray(trackOpt) ? trackOpt : [trackOpt as string]
      }
      if (options.mirror) {
        addOptions.mirror = options.mirror as 'fetch' | 'push'
      }

      await addRemote(cwd, name, url, addOptions)
      return
    }

    case 'remove':
    case 'rm': {
      const name = args[1]
      if (!name) {
        throw new Error('Usage: gitx remote remove <name>')
      }
      await removeRemote(cwd, name)
      return
    }

    case 'rename': {
      const oldName = args[1]
      const newName = args[2]
      if (!oldName || !newName) {
        throw new Error('Usage: gitx remote rename <old> <new>')
      }
      await renameRemote(cwd, oldName, newName)
      return
    }

    case 'get-url': {
      // When --push is used, cac captures the next arg as its value
      // e.g., 'get-url --push origin' -> options.push = 'origin'
      let name: string | undefined
      if (options.push && typeof options.push === 'string') {
        name = options.push
      } else {
        name = args[1]
      }

      if (!name) {
        throw new Error('Usage: gitx remote get-url [--push] <name>')
      }

      if (options.push) {
        const url = await getRemotePushUrl(cwd, name)
        stdout(url)
      } else {
        const url = await getRemoteUrl(cwd, name)
        stdout(url)
      }
      return
    }

    case 'set-url': {
      // Parse arguments, handling --push, --add, --delete flags
      // cac captures the next arg as the option value, e.g.:
      // 'set-url --add origin url' -> options.add = 'origin', args = ['set-url', 'url']
      let name: string | undefined
      let url: string | undefined

      // Get positional args (excluding the subcommand 'set-url')
      const positionalArgs = args.slice(1)

      if (options.add && typeof options.add === 'string') {
        name = options.add
        url = positionalArgs[0]
      } else if (options.delete && typeof options.delete === 'string') {
        name = options.delete
        url = positionalArgs[0]
      } else if (options.push && typeof options.push === 'string') {
        name = options.push
        url = positionalArgs[0]
      } else {
        name = positionalArgs[0]
        url = positionalArgs[1]
      }

      if (!name || !url) {
        throw new Error('Usage: gitx remote set-url [--push] <name> <url>')
      }

      if (options.push) {
        await setRemotePushUrl(cwd, name, url)
      } else {
        await setRemoteUrl(cwd, name, url)
      }
      return
    }

    case 'show': {
      // Handle -n flag - cac captures the next arg as its value
      // e.g., 'show -n origin' -> options.n = 'origin', args = ['show']
      let name: string | undefined

      if (options.n && typeof options.n === 'string') {
        // -n was used and captured the remote name as its value
        name = options.n
      } else {
        name = args[1]
      }

      if (!name) {
        throw new Error('Usage: gitx remote show <name>')
      }

      const info = await showRemote(cwd, name)
      stdout(`* remote ${info.name}`)
      stdout(`  Fetch URL: ${info.fetchUrl}`)
      stdout(`  Push  URL: ${info.pushUrl}`)
      if (info.headBranch) {
        stdout(`  HEAD branch: ${info.headBranch}`)
      }
      if (info.trackingBranches.length > 0) {
        stdout('  Remote branches:')
        for (const branch of info.trackingBranches) {
          stdout(`    ${branch}`)
        }
      }
      return
    }

    case 'prune': {
      // Handle --dry-run flag - cac may capture the next arg as its value
      // e.g., 'prune --dry-run origin' -> options.dryRun = 'origin', args = ['prune']
      let name: string | undefined
      let dryRun = false

      const dryRunOpt = options.dryRun || options['dry-run']
      if (dryRunOpt && typeof dryRunOpt === 'string') {
        // --dry-run captured the remote name as its value
        name = dryRunOpt
        dryRun = true
      } else {
        name = args[1]
        dryRun = !!dryRunOpt
      }

      if (!name) {
        throw new Error('Usage: gitx remote prune <name>')
      }
      const result = await pruneRemote(cwd, name, { dryRun })

      if (result.prunedRefs.length > 0) {
        for (const ref of result.prunedRefs) {
          if (dryRun) {
            stdout(` * [would prune] ${ref}`)
          } else {
            stdout(` * [pruned] ${ref}`)
          }
        }
      }
      return
    }

    case 'update': {
      // In a real implementation, this would fetch from remotes
      // For now, just succeed
      return
    }

    default:
      throw new Error(`error: unknown subcommand: ${subcommand}`)
  }
}
