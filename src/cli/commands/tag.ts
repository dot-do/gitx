/**
 * @fileoverview Git Tag Command (Stub - RED phase)
 *
 * This module will implement the `gitx tag` command for managing Git tags.
 * Features include:
 * - Listing tags with optional filtering and sorting
 * - Creating lightweight and annotated tags
 * - Deleting tags
 * - Showing tag details
 *
 * @module cli/commands/tag
 */

import type { CommandContext } from '../index'

// ============================================================================
// Types
// ============================================================================

/**
 * Information about a git tag.
 */
export interface TagInfo {
  /** Tag name */
  name: string
  /** SHA the tag points to (for lightweight) or tag object SHA (for annotated) */
  sha: string
  /** Tag type: 'lightweight' or 'annotated' */
  type: 'lightweight' | 'annotated'
  /** For annotated tags: the commit SHA being tagged */
  targetSha?: string
  /** Tag message (for annotated tags) */
  message?: string
  /** Tagger information (for annotated tags) */
  tagger?: {
    name: string
    email: string
    timestamp?: number
  }
}

/**
 * Options for creating a tag.
 */
export interface CreateTagOptions {
  /** Create an annotated tag */
  annotated?: boolean
  /** Tag message (implies annotated if provided) */
  message?: string
  /** Target commit SHA or ref (defaults to HEAD) */
  target?: string
  /** Force overwrite if tag exists */
  force?: boolean
}

/**
 * Options for listing tags.
 */
export interface ListTagOptions {
  /** Pattern to filter tags (glob-like) */
  pattern?: string
  /** Sort order: 'name', 'version', 'creatordate' */
  sort?: 'name' | 'version' | 'creatordate'
  /** Sort direction */
  sortDirection?: 'asc' | 'desc'
  /** Filter tags pointing to specific commit */
  pointsAt?: string
  /** Filter tags containing specific commit */
  contains?: string
  /** Include tag messages in output */
  showMessages?: boolean
  /** Number of message lines to show */
  messageLines?: number
}

// ============================================================================
// Stub Implementations (to be implemented in GREEN phase)
// ============================================================================

/**
 * List all tags in the repository.
 *
 * @param cwd - Working directory
 * @param options - List options
 * @returns Array of tag info
 * @throws Error if not in a git repository
 */
export async function listTags(cwd: string, options?: ListTagOptions): Promise<TagInfo[]> {
  // TODO: Implement in GREEN phase
  throw new Error('Not implemented')
}

/**
 * Create a new tag.
 *
 * @param cwd - Working directory
 * @param name - Tag name
 * @param options - Creation options
 * @throws Error if not in a git repository
 * @throws Error if tag already exists (unless force)
 * @throws Error if tag name is invalid
 * @throws Error if annotated tag without message
 */
export async function createTag(cwd: string, name: string, options?: CreateTagOptions): Promise<void> {
  // TODO: Implement in GREEN phase
  throw new Error('Not implemented')
}

/**
 * Delete a tag.
 *
 * @param cwd - Working directory
 * @param name - Tag name to delete
 * @throws Error if not in a git repository
 * @throws Error if tag does not exist
 */
export async function deleteTag(cwd: string, name: string): Promise<void> {
  // TODO: Implement in GREEN phase
  throw new Error('Not implemented')
}

/**
 * Show detailed information about a tag.
 *
 * @param cwd - Working directory
 * @param name - Tag name
 * @returns Tag info with full details
 * @throws Error if not in a git repository
 * @throws Error if tag does not exist
 */
export async function showTag(cwd: string, name: string): Promise<TagInfo> {
  // TODO: Implement in GREEN phase
  throw new Error('Not implemented')
}

/**
 * Execute the tag command from the CLI.
 *
 * @param ctx - Command context
 */
export async function tagCommand(ctx: CommandContext): Promise<void> {
  // TODO: Implement in GREEN phase
  throw new Error('Not implemented')
}
