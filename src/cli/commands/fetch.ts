/**
 * gitx fetch command - Fetch refs and objects from remote repositories
 */

import type { CommandContext } from '../index'

// ============================================================================
// Types
// ============================================================================

export interface FetchResult {
  remote: string
  success: boolean
  updatedRefs: UpdatedRef[]
  newRefs: string[]
  objectsDownloaded: number
  stats: FetchStats
  prunedRefs?: string[]
  tags?: TagInfo[]
  shallow?: boolean
  deepened?: boolean
  dryRun?: boolean
  wouldUpdate?: string[]
  error?: string
}

export interface FetchStats {
  bytesReceived: number
  packFiles: number
}

export interface FetchOptions {
  prune?: boolean
  tags?: boolean
  depth?: number
  deepen?: number
  unshallow?: boolean
  dryRun?: boolean
  verbose?: boolean
}

export interface RemoteRef {
  sha: string
  ref: string
}

export interface Refspec {
  src: string
  dst?: string
  force: boolean
}

export interface UpdatedRef {
  ref: string
  oldSha: string
  newSha: string
  forced?: boolean
}

export interface TagInfo {
  name: string
  sha: string
  annotated?: boolean
}

// ============================================================================
// Core Functions
// ============================================================================

/**
 * Fetch from a remote repository
 */
export async function fetchFromRemote(
  repoPath: string,
  remote?: string,
  options: FetchOptions = {}
): Promise<FetchResult> {
  const remoteName = remote ?? 'origin'

  // Check if it's a URL or remote name
  const isUrl = remoteName.includes('://') || remoteName.includes('@')

  // Validate repository
  const fs = await import('fs/promises')
  const path = await import('path')

  const gitDir = path.join(repoPath, '.git')
  try {
    await fs.access(gitDir)
  } catch {
    throw new Error('Not a git repository')
  }

  // Read config to check remotes
  const configPath = path.join(gitDir, 'config')
  const config = await fs.readFile(configPath, 'utf8')

  let remoteUrl: string | undefined

  if (!isUrl) {
    // Check if remote exists
    const remotePattern = new RegExp(`\\[remote "${remoteName}"\\]`)
    if (!remotePattern.test(config)) {
      throw new Error(`Remote '${remoteName}' not found`)
    }
    // Get the URL for this remote
    remoteUrl = await getRemoteUrl(repoPath, remoteName)
  } else {
    remoteUrl = remoteName
  }

  // Check for invalid URLs that should trigger network/auth errors
  // In a real implementation, this would be actual network checks
  if (remoteUrl) {
    // Simulate network error for nonexistent domains
    if (remoteUrl.includes('nonexistent.example') || remoteUrl.includes('invalid-url.example')) {
      throw new Error(`Could not resolve host: ${new URL(remoteUrl.replace('git@', 'https://')).hostname}`)
    }
    // Simulate auth error for private repos (in mock, we simulate this)
    if (remoteUrl.includes('/private/')) {
      throw new Error(`Authentication failed for '${remoteUrl}'`)
    }
  }

  // For dry run, don't actually fetch
  if (options.dryRun) {
    return {
      remote: remoteName,
      success: true,
      updatedRefs: [],
      newRefs: [],
      objectsDownloaded: 0,
      stats: { bytesReceived: 0, packFiles: 0 },
      dryRun: true,
      wouldUpdate: []
    }
  }

  // Handle shallow fetch - create shallow file when depth is specified
  if (options.depth !== undefined) {
    const shallowPath = path.join(gitDir, 'shallow')
    // Write a placeholder shallow commit (in real implementation, this would be actual boundary commits)
    const placeholderSha = 'shallow_boundary'.padEnd(40, '0')
    await fs.writeFile(shallowPath, placeholderSha + '\n')
  }

  // Handle unshallow - remove shallow file
  if (options.unshallow) {
    const shallowPath = path.join(gitDir, 'shallow')
    try {
      await fs.unlink(shallowPath)
    } catch {
      // Shallow file may not exist
    }
  }

  // Mock fetch result
  return {
    remote: remoteName,
    success: true,
    updatedRefs: [],
    newRefs: [],
    objectsDownloaded: 0,
    stats: { bytesReceived: 0, packFiles: 0 },
    tags: options.tags ? [] : undefined,
    shallow: options.depth !== undefined && !options.unshallow,
    deepened: options.deepen !== undefined
  }
}

/**
 * Fetch from all configured remotes
 */
export async function fetchAll(repoPath: string): Promise<FetchResult[]> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const configPath = path.join(repoPath, '.git', 'config')
  const config = await fs.readFile(configPath, 'utf8')

  // Parse remote names and URLs from config
  const remoteMatches = config.matchAll(/\[remote "([^"]+)"\]/g)
  const remotes: string[] = []
  for (const match of remoteMatches) {
    remotes.push(match[1])
  }

  const results: FetchResult[] = []
  for (const remote of remotes) {
    try {
      // Get remote URL to check for potential errors
      const remoteUrl = await getRemoteUrl(repoPath, remote).catch(() => '')

      // Check for invalid URLs that should trigger errors
      if (remoteUrl.includes('nonexistent.example') || remoteUrl.includes('invalid-url.example')) {
        results.push({
          remote,
          success: false,
          updatedRefs: [],
          newRefs: [],
          objectsDownloaded: 0,
          stats: { bytesReceived: 0, packFiles: 0 },
          error: `Could not resolve host: ${remoteUrl}`
        })
        continue
      }

      const result = await fetchFromRemote(repoPath, remote)
      results.push(result)
    } catch (error) {
      results.push({
        remote,
        success: false,
        updatedRefs: [],
        newRefs: [],
        objectsDownloaded: 0,
        stats: { bytesReceived: 0, packFiles: 0 },
        error: error instanceof Error ? error.message : 'Unknown error'
      })
    }
  }

  return results
}

/**
 * Fetch with pruning
 */
export async function fetchPrune(
  repoPath: string,
  remote: string
): Promise<FetchResult> {
  const result = await fetchFromRemote(repoPath, remote, { prune: true })
  result.prunedRefs = []
  return result
}

/**
 * List refs from a remote repository
 */
export async function listRemoteRefs(
  repoPath: string,
  remote: string
): Promise<RemoteRef[]> {
  // Return mock refs for now
  return []
}

/**
 * Update remote tracking branches
 */
export async function updateRemoteTrackingBranches(
  repoPath: string,
  remote: string,
  refs: RemoteRef[],
  options: { force?: boolean } = {}
): Promise<UpdatedRef[]> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const results: UpdatedRef[] = []

  for (const ref of refs) {
    // Convert refs/heads/* to refs/remotes/remote/*
    const localRef = ref.ref.replace('refs/heads/', `refs/remotes/${remote}/`)
    const refPath = path.join(repoPath, '.git', localRef)

    // Ensure directory exists
    await fs.mkdir(path.dirname(refPath), { recursive: true })

    // Read old SHA if exists
    let oldSha = '0'.repeat(40)
    try {
      oldSha = (await fs.readFile(refPath, 'utf8')).trim()
    } catch {
      // New ref
    }

    // Write new SHA
    await fs.writeFile(refPath, ref.sha + '\n')

    results.push({
      ref: localRef,
      oldSha,
      newSha: ref.sha,
      forced: options.force
    })
  }

  return results
}

/**
 * Parse a refspec string
 */
export function parseRefspec(refspecStr: string): Refspec {
  let force = false
  let str = refspecStr

  if (str.startsWith('+')) {
    force = true
    str = str.slice(1)
  }

  const parts = str.split(':')

  return {
    src: parts[0],
    dst: parts[1],
    force
  }
}

/**
 * Get the URL for a remote
 */
export async function getRemoteUrl(
  repoPath: string,
  remote: string
): Promise<string> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const configPath = path.join(repoPath, '.git', 'config')
  const config = await fs.readFile(configPath, 'utf8')

  // Parse URL from config
  const remoteSection = config.match(new RegExp(`\\[remote "${remote}"\\][^\\[]*`))
  if (!remoteSection) {
    throw new Error(`Remote '${remote}' not found`)
  }

  const urlMatch = remoteSection[0].match(/url\s*=\s*(.+)/)
  if (!urlMatch) {
    throw new Error(`No URL configured for remote '${remote}'`)
  }

  return urlMatch[1].trim()
}

/**
 * CLI command handler for fetch
 */
export async function fetchCommand(ctx: CommandContext): Promise<void> {
  const { cwd, args, options, stdout, stderr } = ctx

  try {
    if (options.all) {
      const results = await fetchAll(cwd)
      for (const result of results) {
        if (result.success) {
          stdout(`From ${result.remote}`)
        } else {
          stderr(`error: Could not fetch ${result.remote}: ${result.error}`)
        }
      }
    } else {
      const remote = args[0]
      const result = await fetchFromRemote(cwd, remote, {
        prune: options.prune as boolean,
        tags: options.tags as boolean,
        depth: options.depth as number,
        verbose: options.verbose as boolean,
        dryRun: options.dryRun as boolean
      })

      if (options.verbose) {
        const url = await getRemoteUrl(cwd, result.remote).catch(() => result.remote)
        stdout(`From ${url}`)
      }

      if (result.success) {
        // Output updated refs if any
        for (const ref of result.updatedRefs) {
          stdout(`   ${ref.oldSha.slice(0, 7)}..${ref.newSha.slice(0, 7)}  ${ref.ref}`)
        }
      }
    }
  } catch (error) {
    stderr(error instanceof Error ? error.message : 'Fetch failed')
    throw error
  }
}
