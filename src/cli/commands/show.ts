/**
 * Git Show Command
 *
 * RED phase stub - all functions throw "Not implemented"
 * This file exists to allow tests to import and fail properly.
 */

import { CommandContext } from '../index'
import { FSAdapter } from '../fs-adapter'

// ============================================================================
// Types
// ============================================================================

/**
 * Options for the show command
 */
export interface ShowOptions {
  /** Output format: commit, diff, raw */
  format?: 'commit' | 'diff' | 'raw'
  /** Hide the diff output */
  noPatch?: boolean
  /** Show diffstat */
  stat?: boolean
  /** Show numeric diffstat */
  numstat?: boolean
  /** Show only changed file names */
  nameOnly?: boolean
  /** Show file names with status */
  nameStatus?: boolean
  /** Specific file path to show */
  path?: string
  /** Show tag details for annotated tags */
  showTagDetails?: boolean
}

/**
 * Author/committer information
 */
export interface PersonInfo {
  name: string
  email: string
  date: Date
}

/**
 * Commit information
 */
export interface CommitInfo {
  sha: string
  tree: string
  parents: string[]
  author: PersonInfo
  committer?: PersonInfo
  message: string
  isMerge: boolean
}

/**
 * Tag information
 */
export interface TagInfo {
  name: string
  target: string
  tagger?: PersonInfo
  message?: string
}

/**
 * Tree entry information
 */
export interface TreeEntry {
  mode: string
  type: string
  sha: string
  name: string
}

/**
 * Tree information
 */
export interface TreeInfo {
  sha: string
  entries: TreeEntry[]
}

/**
 * Diff line information
 */
export interface DiffLine {
  type: 'addition' | 'deletion' | 'context'
  content: string
  oldLineNo?: number
  newLineNo?: number
}

/**
 * Diff hunk information
 */
export interface DiffHunk {
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
  lines: DiffLine[]
}

/**
 * Diff entry for a single file
 */
export interface DiffEntry {
  path: string
  oldPath?: string
  status: string
  hunks: DiffHunk[]
}

/**
 * Diff result
 */
export interface DiffResult {
  entries: DiffEntry[]
}

/**
 * File status entry
 */
export interface FileStatus {
  path: string
  status: string
}

/**
 * Numeric stat entry
 */
export interface NumstatEntry {
  path: string
  additions: number
  deletions: number
}

/**
 * Stats summary
 */
export interface StatsSummary {
  filesChanged: number
  insertions: number
  deletions: number
}

/**
 * Result from the show command
 */
export interface ShowResult {
  /** Commit information (when showing a commit) */
  commit?: CommitInfo
  /** Tag information (when showing an annotated tag) */
  tag?: TagInfo
  /** Tree information (when showing a tree) */
  tree?: TreeInfo
  /** Diff output */
  diff?: DiffResult
  /** File content (when showing a file at revision) */
  fileContent?: string
  /** Whether the file is binary */
  isBinary?: boolean
  /** Raw object content */
  rawContent?: string
  /** Changed file names */
  changedFiles?: string[]
  /** File statuses */
  fileStatuses?: FileStatus[]
  /** Numeric stats */
  numstats?: NumstatEntry[]
  /** Stats summary */
  stats?: StatsSummary
}

/**
 * Parsed revision:path result
 */
export interface ParsedRevisionPath {
  revision: string
  path?: string
}

// ============================================================================
// Functions
// ============================================================================

/**
 * CLI command handler for show
 */
export async function showCommand(ctx: CommandContext): Promise<void> {
  throw new Error('Not implemented')
}

/**
 * Get show information for a revision
 */
export async function getShow(
  adapter: FSAdapter,
  revision: string,
  options?: ShowOptions
): Promise<ShowResult> {
  throw new Error('Not implemented')
}

/**
 * Format show output for display
 */
export function formatShowOutput(result: ShowResult, options?: ShowOptions): string {
  throw new Error('Not implemented')
}

/**
 * Parse revision:path syntax
 */
export function parseRevisionPath(input: string): ParsedRevisionPath {
  throw new Error('Not implemented')
}
