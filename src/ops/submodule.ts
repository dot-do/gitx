/**
 * @fileoverview Git Submodules Support
 *
 * Provides functionality for working with Git submodules:
 * - Parse and serialize .gitmodules file (INI format)
 * - Handle gitlink entries in trees (mode 160000)
 * - List and add submodules
 *
 * ## Submodule Basics
 *
 * A Git submodule consists of:
 * 1. An entry in .gitmodules file with path, URL, and optional branch
 * 2. A gitlink entry in the tree (mode 160000) with the commit SHA of the submodule
 *
 * ## .gitmodules Format
 *
 * ```ini
 * [submodule "path/to/submodule"]
 *     path = path/to/submodule
 *     url = https://github.com/user/repo.git
 *     branch = main
 * ```
 *
 * ## Usage Example
 *
 * ```typescript
 * import { parseGitmodules, serializeGitmodules, getSubmodules, addSubmodule } from './ops/submodule'
 *
 * // Parse existing .gitmodules
 * const modules = parseGitmodules(content)
 *
 * // Get submodules from a tree
 * const submodules = await getSubmodules('HEAD', store)
 *
 * // Add a new submodule
 * await addSubmodule({
 *   url: 'https://github.com/user/repo.git',
 *   path: 'lib/external',
 *   branch: 'main'
 * }, store)
 * ```
 *
 * @module ops/submodule
 */

import type { TreeEntry, TreeObject } from '../types/objects'
import type { ObjectStore } from '../types/storage'

// ============================================================================
// Constants
// ============================================================================

/**
 * Git file mode for submodules (gitlinks).
 *
 * @description
 * Mode 160000 indicates a gitlink entry in a tree object.
 * The entry's SHA points to a commit in the submodule repository.
 */
export const GITLINK_MODE = '160000'

/**
 * Path to the .gitmodules file in a repository.
 */
export const GITMODULES_PATH = '.gitmodules'

// ============================================================================
// Types
// ============================================================================

/**
 * Configuration for a Git submodule.
 *
 * @description
 * Represents the configuration stored in .gitmodules for a single submodule.
 * The 'name' is typically the same as 'path' but can differ.
 *
 * @example
 * ```typescript
 * const config: SubmoduleConfig = {
 *   name: 'lib/external',
 *   path: 'lib/external',
 *   url: 'https://github.com/user/repo.git',
 *   branch: 'main'
 * }
 * ```
 */
export interface SubmoduleConfig {
  /** Submodule name (used in [submodule "name"] section) */
  name: string

  /** Path where the submodule is checked out (relative to repo root) */
  path: string

  /** URL of the submodule repository */
  url: string

  /** Branch to track (optional) */
  branch?: string

  /** Whether to perform a shallow clone (optional) */
  shallow?: boolean

  /** Whether updates should be rebased (optional) */
  update?: 'checkout' | 'rebase' | 'merge' | 'none'

  /** Whether to ignore changes in the submodule (optional) */
  ignore?: 'dirty' | 'all' | 'untracked' | 'none'

  /** Whether to fetch submodule recursively (optional) */
  fetchRecurseSubmodules?: boolean
}

/**
 * A submodule entry with its config and current commit SHA.
 *
 * @description
 * Combines the .gitmodules configuration with the actual commit SHA
 * from the parent repository's tree.
 */
export interface SubmoduleEntry {
  /** Configuration from .gitmodules */
  config: SubmoduleConfig

  /** Commit SHA the submodule points to (from gitlink in tree) */
  commitSha: string
}

/**
 * Options for adding a submodule.
 */
export interface AddSubmoduleOptions {
  /** URL of the submodule repository */
  url: string

  /** Path where to add the submodule */
  path: string

  /** Branch to track (optional) */
  branch?: string

  /** Commit SHA to pin (defaults to HEAD of the branch) */
  commitSha?: string

  /** Force adding even if path exists */
  force?: boolean
}

/**
 * Result of adding a submodule.
 */
export interface AddSubmoduleResult {
  /** The submodule configuration */
  config: SubmoduleConfig

  /** Commit SHA the submodule points to */
  commitSha: string

  /** Whether .gitmodules was created (vs. updated) */
  gitmodulesCreated: boolean

  /** New .gitmodules content */
  gitmodulesContent: string

  /** Tree entry for the gitlink */
  treeEntry: TreeEntry
}

// ============================================================================
// Text Utilities
// ============================================================================

const encoder = new TextEncoder()
const decoder = new TextDecoder()

// ============================================================================
// .gitmodules Parsing
// ============================================================================

/**
 * Parse .gitmodules file content into an array of SubmoduleConfig.
 *
 * @description
 * Parses the INI-format .gitmodules file used by Git to track submodule
 * configurations. Each [submodule "name"] section defines a submodule.
 *
 * @param content - The .gitmodules file content as a string
 * @returns Array of parsed submodule configurations
 *
 * @throws {Error} If the content has invalid format
 *
 * @example
 * ```typescript
 * const content = `[submodule "lib"]
 *     path = lib
 *     url = https://github.com/user/lib.git
 *     branch = main`
 *
 * const modules = parseGitmodules(content)
 * // [{ name: 'lib', path: 'lib', url: '...', branch: 'main' }]
 * ```
 */
export function parseGitmodules(content: string): SubmoduleConfig[] {
  const modules: SubmoduleConfig[] = []
  const lines = content.split('\n')

  let currentModule: Partial<SubmoduleConfig> | null = null

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line === undefined) continue

    const trimmedLine = line.trim()

    // Skip empty lines and comments
    if (trimmedLine === '' || trimmedLine.startsWith('#') || trimmedLine.startsWith(';')) {
      continue
    }

    // Section header: [submodule "name"]
    const sectionMatch = trimmedLine.match(/^\[submodule\s+"([^"]+)"\]$/i)
    if (sectionMatch && sectionMatch[1]) {
      // Save previous module if exists
      if (currentModule && currentModule.name && currentModule.path && currentModule.url) {
        modules.push(currentModule as SubmoduleConfig)
      }

      // Start new module
      currentModule = {
        name: sectionMatch[1],
      }
      continue
    }

    // Skip non-submodule sections
    if (trimmedLine.startsWith('[')) {
      // Save previous module if exists
      if (currentModule && currentModule.name && currentModule.path && currentModule.url) {
        modules.push(currentModule as SubmoduleConfig)
      }
      currentModule = null
      continue
    }

    // Key-value pair
    if (currentModule) {
      // Handle both "key = value" and "key=value" formats
      const kvMatch = trimmedLine.match(/^(\w+)\s*=\s*(.*)$/)
      if (kvMatch) {
        const key = kvMatch[1]?.toLowerCase()
        const value = kvMatch[2]?.trim() ?? ''

        switch (key) {
          case 'path':
            currentModule.path = value
            break
          case 'url':
            currentModule.url = value
            break
          case 'branch':
            if (value) {
              currentModule.branch = value
            }
            break
          case 'shallow':
            currentModule.shallow = value === 'true'
            break
          case 'update':
            if (value === 'checkout' || value === 'rebase' || value === 'merge' || value === 'none') {
              currentModule.update = value
            }
            break
          case 'ignore':
            if (value === 'dirty' || value === 'all' || value === 'untracked' || value === 'none') {
              currentModule.ignore = value
            }
            break
          case 'fetchrecursesubmodules':
            currentModule.fetchRecurseSubmodules = value === 'true'
            break
        }
      }
    }
  }

  // Don't forget the last module
  if (currentModule && currentModule.name && currentModule.path && currentModule.url) {
    modules.push(currentModule as SubmoduleConfig)
  }

  return modules
}

/**
 * Serialize an array of SubmoduleConfig into .gitmodules format.
 *
 * @description
 * Converts an array of submodule configurations back into the INI-format
 * .gitmodules file content.
 *
 * @param modules - Array of submodule configurations
 * @returns The .gitmodules file content as a string
 *
 * @example
 * ```typescript
 * const modules: SubmoduleConfig[] = [{
 *   name: 'lib',
 *   path: 'lib',
 *   url: 'https://github.com/user/lib.git',
 *   branch: 'main'
 * }]
 *
 * const content = serializeGitmodules(modules)
 * // [submodule "lib"]
 * //     path = lib
 * //     url = https://github.com/user/lib.git
 * //     branch = main
 * ```
 */
export function serializeGitmodules(modules: SubmoduleConfig[]): string {
  const sections: string[] = []

  for (const module of modules) {
    const lines: string[] = []
    lines.push(`[submodule "${module.name}"]`)
    lines.push(`\tpath = ${module.path}`)
    lines.push(`\turl = ${module.url}`)

    if (module.branch !== undefined) {
      lines.push(`\tbranch = ${module.branch}`)
    }

    if (module.shallow !== undefined) {
      lines.push(`\tshallow = ${module.shallow}`)
    }

    if (module.update !== undefined) {
      lines.push(`\tupdate = ${module.update}`)
    }

    if (module.ignore !== undefined) {
      lines.push(`\tignore = ${module.ignore}`)
    }

    if (module.fetchRecurseSubmodules !== undefined) {
      lines.push(`\tfetchRecurseSubmodules = ${module.fetchRecurseSubmodules}`)
    }

    sections.push(lines.join('\n'))
  }

  return sections.join('\n')
}

// ============================================================================
// Tree Entry Helpers
// ============================================================================

/**
 * Check if a tree entry is a gitlink (submodule reference).
 *
 * @description
 * Gitlinks have mode 160000 and point to a commit in the submodule.
 *
 * @param entry - Tree entry to check
 * @returns True if the entry is a gitlink
 *
 * @example
 * ```typescript
 * const entry: TreeEntry = { mode: '160000', name: 'submodule', sha: '...' }
 * if (isGitlink(entry)) {
 *   console.log('This is a submodule!')
 * }
 * ```
 */
export function isGitlink(entry: TreeEntry): boolean {
  return entry.mode === GITLINK_MODE
}

/**
 * Create a gitlink tree entry for a submodule.
 *
 * @description
 * Creates a tree entry with mode 160000 for a submodule at the given path.
 *
 * @param path - Submodule path (just the name component for tree entry)
 * @param commitSha - Commit SHA the submodule points to
 * @returns A tree entry for the gitlink
 *
 * @example
 * ```typescript
 * const entry = createGitlinkEntry('lib/submodule', 'abc123...')
 * // { mode: '160000', name: 'lib/submodule', sha: 'abc123...' }
 * ```
 */
export function createGitlinkEntry(name: string, commitSha: string): TreeEntry {
  if (!/^[0-9a-f]{40}$/i.test(commitSha)) {
    throw new Error(`Invalid commit SHA: ${commitSha}`)
  }

  return {
    mode: GITLINK_MODE,
    name,
    sha: commitSha.toLowerCase(),
  }
}

// ============================================================================
// Submodule Operations
// ============================================================================

/**
 * Get all submodules from a tree-ish reference.
 *
 * @description
 * Retrieves all submodules from the given tree-ish (commit SHA, branch name,
 * or 'HEAD'). Combines information from .gitmodules with the gitlink entries
 * in the tree.
 *
 * @param treeish - Commit SHA or ref name to get submodules from
 * @param store - Object store for retrieving objects
 * @returns Array of submodule entries with their configurations and commit SHAs
 *
 * @example
 * ```typescript
 * const submodules = await getSubmodules('HEAD', store)
 * for (const sub of submodules) {
 *   console.log(`${sub.config.path} -> ${sub.commitSha}`)
 * }
 * ```
 */
export async function getSubmodules(
  treeish: string,
  store: ObjectStore
): Promise<SubmoduleEntry[]> {
  // Resolve treeish to a commit
  let commitSha = treeish

  // If it looks like a ref, resolve it
  if (!/^[0-9a-f]{40}$/i.test(treeish)) {
    const ref = treeish === 'HEAD' ? 'HEAD' : `refs/heads/${treeish}`
    const resolved = await store.getRef(ref)
    if (!resolved) {
      throw new Error(`Could not resolve ref: ${treeish}`)
    }
    commitSha = resolved
  }

  // Get the commit
  const commitObj = await store.getObject(commitSha)
  if (!commitObj || commitObj.type !== 'commit') {
    throw new Error(`Not a commit: ${commitSha}`)
  }

  // Parse commit to get tree SHA
  const commitData = decoder.decode(commitObj.data)
  const treeMatch = commitData.match(/^tree ([0-9a-f]{40})/m)
  if (!treeMatch || !treeMatch[1]) {
    throw new Error(`Invalid commit format: ${commitSha}`)
  }
  const treeSha = treeMatch[1]

  // Get the tree
  const tree = await store.getTree(treeSha)
  if (!tree) {
    throw new Error(`Tree not found: ${treeSha}`)
  }

  // Find .gitmodules
  const gitmodulesEntry = tree.entries.find(e => e.name === GITMODULES_PATH)
  if (!gitmodulesEntry) {
    // No .gitmodules means no submodules
    return []
  }

  // Get .gitmodules content
  const gitmodulesBlob = await store.getBlob(gitmodulesEntry.sha)
  if (!gitmodulesBlob) {
    throw new Error(`.gitmodules blob not found: ${gitmodulesEntry.sha}`)
  }

  const gitmodulesContent = decoder.decode(gitmodulesBlob)
  const configs = parseGitmodules(gitmodulesContent)

  // Build a map of path -> config for quick lookup
  const configByPath = new Map<string, SubmoduleConfig>()
  for (const config of configs) {
    configByPath.set(config.path, config)
  }

  // Find all gitlinks in the tree (recursively)
  const submodules: SubmoduleEntry[] = []

  async function findGitlinks(currentTree: TreeObject, prefix: string): Promise<void> {
    for (const entry of currentTree.entries) {
      const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name

      if (isGitlink(entry)) {
        const config = configByPath.get(fullPath)
        if (config) {
          submodules.push({
            config,
            commitSha: entry.sha,
          })
        } else {
          // Gitlink without config - create minimal config
          submodules.push({
            config: {
              name: fullPath,
              path: fullPath,
              url: '', // Unknown URL
            },
            commitSha: entry.sha,
          })
        }
      } else if (entry.mode === '040000') {
        // Recurse into directories
        const subtree = await store.getTree(entry.sha)
        if (subtree) {
          await findGitlinks(subtree, fullPath)
        }
      }
    }
  }

  await findGitlinks(tree, '')

  return submodules
}

/**
 * Get a specific submodule by path.
 *
 * @description
 * Retrieves a single submodule's configuration and commit SHA by its path.
 *
 * @param path - Path of the submodule
 * @param treeish - Commit SHA or ref name
 * @param store - Object store
 * @returns The submodule entry or null if not found
 *
 * @example
 * ```typescript
 * const sub = await getSubmodule('lib/external', 'HEAD', store)
 * if (sub) {
 *   console.log(`Submodule at commit: ${sub.commitSha}`)
 * }
 * ```
 */
export async function getSubmodule(
  path: string,
  treeish: string,
  store: ObjectStore
): Promise<SubmoduleEntry | null> {
  const submodules = await getSubmodules(treeish, store)
  return submodules.find(s => s.config.path === path) ?? null
}

/**
 * Parse .gitmodules content and return configs.
 *
 * @description
 * Convenience function to get submodule configs from a blob.
 *
 * @param blob - The .gitmodules blob content
 * @returns Array of submodule configurations
 */
export function parseGitmodulesBlob(blob: Uint8Array): SubmoduleConfig[] {
  return parseGitmodules(decoder.decode(blob))
}

/**
 * Create .gitmodules blob content.
 *
 * @description
 * Convenience function to create .gitmodules blob from configs.
 *
 * @param modules - Array of submodule configurations
 * @returns The blob content as Uint8Array
 */
export function createGitmodulesBlob(modules: SubmoduleConfig[]): Uint8Array {
  return encoder.encode(serializeGitmodules(modules))
}

/**
 * Add a submodule configuration to existing .gitmodules content.
 *
 * @description
 * Adds a new submodule configuration to the .gitmodules file content.
 * Does not actually modify the tree or store anything.
 *
 * @param content - Existing .gitmodules content (or empty string)
 * @param config - Submodule configuration to add
 * @returns Updated .gitmodules content
 *
 * @throws {Error} If a submodule with the same path already exists
 *
 * @example
 * ```typescript
 * const content = await getGitmodulesContent(store)
 * const newContent = addSubmoduleConfig(content, {
 *   name: 'lib',
 *   path: 'lib',
 *   url: 'https://github.com/user/lib.git'
 * })
 * ```
 */
export function addSubmoduleConfig(content: string, config: SubmoduleConfig): string {
  const existing = content ? parseGitmodules(content) : []

  // Check for duplicates
  if (existing.some(m => m.path === config.path)) {
    throw new Error(`Submodule at path '${config.path}' already exists`)
  }

  if (existing.some(m => m.name === config.name)) {
    throw new Error(`Submodule with name '${config.name}' already exists`)
  }

  existing.push(config)
  return serializeGitmodules(existing)
}

/**
 * Remove a submodule configuration from .gitmodules content.
 *
 * @description
 * Removes a submodule configuration from the .gitmodules file content by path.
 *
 * @param content - Existing .gitmodules content
 * @param path - Path of the submodule to remove
 * @returns Updated .gitmodules content
 *
 * @throws {Error} If the submodule is not found
 */
export function removeSubmoduleConfig(content: string, path: string): string {
  const existing = parseGitmodules(content)
  const index = existing.findIndex(m => m.path === path)

  if (index === -1) {
    throw new Error(`Submodule at path '${path}' not found`)
  }

  existing.splice(index, 1)
  return serializeGitmodules(existing)
}

/**
 * Update a submodule configuration in .gitmodules content.
 *
 * @description
 * Updates an existing submodule configuration in the .gitmodules file content.
 *
 * @param content - Existing .gitmodules content
 * @param path - Path of the submodule to update
 * @param updates - Partial configuration with fields to update
 * @returns Updated .gitmodules content
 *
 * @throws {Error} If the submodule is not found
 */
export function updateSubmoduleConfig(
  content: string,
  path: string,
  updates: Partial<Omit<SubmoduleConfig, 'name' | 'path'>>
): string {
  const existing = parseGitmodules(content)
  const module = existing.find(m => m.path === path)

  if (!module) {
    throw new Error(`Submodule at path '${path}' not found`)
  }

  // Apply updates
  Object.assign(module, updates)

  return serializeGitmodules(existing)
}

/**
 * Validate a submodule path.
 *
 * @description
 * Checks if a path is valid for a submodule:
 * - Not empty
 * - No leading/trailing slashes
 * - No double slashes
 * - No . or .. components
 * - No .git directory
 *
 * @param path - Path to validate
 * @returns True if valid, false otherwise
 */
export function isValidSubmodulePath(path: string): boolean {
  if (!path || path.length === 0) return false
  if (path.startsWith('/') || path.endsWith('/')) return false
  if (path.includes('//')) return false

  const parts = path.split('/')
  for (const part of parts) {
    if (part === '.' || part === '..') return false
    if (part === '.git') return false
    if (part === '') return false
  }

  return true
}

/**
 * Validate a submodule URL.
 *
 * @description
 * Checks if a URL is valid for a submodule (http, https, git, or ssh).
 *
 * @param url - URL to validate
 * @returns True if valid, false otherwise
 */
export function isValidSubmoduleUrl(url: string): boolean {
  if (!url || url.length === 0) return false

  // Common Git URL formats
  // https://github.com/user/repo.git
  // git@github.com:user/repo.git
  // ssh://git@github.com/user/repo.git
  // git://github.com/user/repo.git

  // HTTP(S) URLs
  if (/^https?:\/\/.+/.test(url)) return true

  // SSH URLs (git@host:path)
  if (/^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+:.+/.test(url)) return true

  // SSH URLs (ssh://...)
  if (/^ssh:\/\/.+/.test(url)) return true

  // Git protocol
  if (/^git:\/\/.+/.test(url)) return true

  // File paths (for local repos)
  if (url.startsWith('/') || url.startsWith('./') || url.startsWith('../')) return true

  return false
}

// ============================================================================
// Exports for index.ts
// ============================================================================

export type {
  TreeEntry,
}
