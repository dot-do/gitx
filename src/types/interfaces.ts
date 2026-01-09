/**
 * @fileoverview Central Interface Definitions
 *
 * This module consolidates common interface patterns used across the gitx codebase.
 * It provides the canonical definitions for:
 *
 * - **ValidationResult**: Standard result type for validation functions
 * - **RefStore**: Interface for branch operations (from ops/branch)
 * - **WireObjectStore**: Specialized ObjectStore for wire protocol operations
 *
 * Note: The primary ObjectStore interfaces remain in types/storage.ts as they are
 * the canonical source and already well-documented with proper layered design.
 *
 * @module types/interfaces
 *
 * @example
 * ```typescript
 * import type { ValidationResult, RefStore } from './types/interfaces'
 *
 * function validateInput(value: string): ValidationResult {
 *   if (!value) {
 *     return { isValid: false, error: 'Value is required' }
 *   }
 *   return { isValid: true }
 * }
 * ```
 */

import type { TreeObject } from './objects'
import type { ValidationResult } from './storage'

// Re-export ValidationResult from storage.ts as the canonical source
export type { ValidationResult }

// ============================================================================
// Validation Result Extended Types
// ============================================================================

/**
 * Validation result that can carry a typed value.
 *
 * @description
 * Use this when validation may return a processed/normalized value.
 * Extends the base ValidationResult from storage.ts.
 *
 * @typeParam T - Type of the value to carry
 *
 * @see ValidationResult - Base validation result from types/storage
 * @see PathValidationResult - From wire/path-security for path validation
 * @see BranchValidationResult - From refs/branch for branch name validation
 *
 * @example
 * ```typescript
 * function validateAndNormalize(input: string): ValidationResultWithValue<string> {
 *   const normalized = input.trim().toLowerCase()
 *   if (!normalized) {
 *     return { isValid: false, error: 'Input is empty' }
 *   }
 *   return { isValid: true, value: normalized }
 * }
 * ```
 */
export interface ValidationResultWithValue<T = void> extends ValidationResult {
  /** The processed/normalized value if validation passed */
  value?: T
}

// ============================================================================
// RefStore Interface (from ops/branch)
// ============================================================================

/**
 * Ref store interface for branch operations.
 *
 * @description
 * Provides methods for reading and writing git refs, including HEAD and
 * symbolic refs. This is the primary interface used by branch operations
 * in src/ops/branch.ts.
 *
 * For lower-level ref storage with locking and packed refs support,
 * see RefStorage in refs/storage.ts.
 *
 * @see RefStorage - Full-featured ref storage with locking
 *
 * @example
 * ```typescript
 * async function getCurrentBranchName(refStore: RefStore): Promise<string | null> {
 *   const headTarget = await refStore.getSymbolicRef('HEAD')
 *   if (headTarget?.startsWith('refs/heads/')) {
 *     return headTarget.slice('refs/heads/'.length)
 *   }
 *   return null
 * }
 * ```
 */
export interface RefStore {
  /**
   * Gets the SHA a ref points to.
   * @param ref - The full ref path (e.g., 'refs/heads/main')
   * @returns The SHA, or null if ref doesn't exist
   */
  getRef(ref: string): Promise<string | null>

  /**
   * Sets a ref to point to a SHA.
   * @param ref - The full ref path
   * @param sha - The target SHA
   */
  setRef(ref: string, sha: string): Promise<void>

  /**
   * Deletes a ref.
   * @param ref - The full ref path to delete
   */
  deleteRef(ref: string): Promise<void>

  /**
   * Lists refs matching a prefix.
   * @param prefix - The prefix to match (e.g., 'refs/heads/')
   * @returns Array of matching refs with their SHAs
   */
  listRefs(prefix?: string): Promise<Array<{ ref: string; sha: string }>>

  /**
   * Gets the current HEAD value (SHA for detached, ref for attached).
   * @returns The HEAD value
   */
  getHead(): Promise<string>

  /**
   * Sets HEAD to a SHA (creates detached HEAD).
   * @param ref - The SHA to point HEAD to
   */
  setHead(ref: string): Promise<void>

  /**
   * Gets the target of a symbolic ref.
   * @param ref - The symbolic ref name (e.g., 'HEAD')
   * @returns The target ref path, or null if not symbolic
   */
  getSymbolicRef(ref: string): Promise<string | null>

  /**
   * Sets a symbolic ref to point to another ref.
   * @param ref - The symbolic ref name
   * @param target - The target ref path
   */
  setSymbolicRef(ref: string, target: string): Promise<void>
}

// ============================================================================
// Wire Protocol Types
// ============================================================================

/**
 * Ref type for wire protocol operations.
 *
 * @description
 * Represents a Git reference with name and SHA target, used by
 * the wire protocol ObjectStore interfaces. For annotated tags,
 * includes the peeled SHA of the target object.
 */
export interface WireRef {
  /** Full ref name (e.g., 'refs/heads/main', 'refs/tags/v1.0.0') */
  name: string
  /** SHA-1 hash the ref points to */
  sha: string
  /** For annotated tags, the SHA of the target object (commit) */
  peeled?: string
}

// ============================================================================
// Wire Protocol ObjectStore Interfaces
// ============================================================================

/**
 * Base object store interface for wire protocol operations.
 *
 * @description
 * Provides common methods needed by both receive-pack and upload-pack.
 * This is a specialized interface for wire protocol, distinct from
 * the general ObjectStore in types/storage.ts.
 *
 * @see ObjectStore in types/storage.ts for the canonical object store interface
 */
export interface WireObjectStoreBase {
  /**
   * Get an object by its SHA.
   * @param sha - The SHA-1 hash of the object
   * @returns The object type and data, or null if not found
   */
  getObject(sha: string): Promise<{ type: string; data: Uint8Array } | null>

  /**
   * Check if an object exists in the store.
   * @param sha - The SHA-1 hash to check
   * @returns true if the object exists
   */
  hasObject(sha: string): Promise<boolean>

  /**
   * Get the parent commit SHAs for a commit.
   * @param sha - The commit SHA
   * @returns Array of parent commit SHAs
   */
  getCommitParents(sha: string): Promise<string[]>

  /**
   * Get all refs in the repository.
   * @returns Array of WireRef objects
   */
  getRefs(): Promise<WireRef[]>
}

/**
 * Object store interface for receive-pack (push) operations.
 *
 * @description
 * Provides all methods needed for handling incoming push requests,
 * including object storage, ref updates, and ancestry checking.
 *
 * @example
 * ```typescript
 * import type { ReceivePackObjectStore } from './types/interfaces'
 *
 * class MyObjectStore implements ReceivePackObjectStore {
 *   async getObject(sha: string) { ... }
 *   async hasObject(sha: string) { ... }
 *   async getCommitParents(sha: string) { ... }
 *   async getRefs() { ... }
 *   async getRef(name: string) { ... }
 *   async setRef(name: string, sha: string) { ... }
 *   async deleteRef(name: string) { ... }
 *   async storeObject(sha: string, type: string, data: Uint8Array) { ... }
 *   async isAncestor(ancestor: string, descendant: string) { ... }
 * }
 * ```
 */
export interface ReceivePackObjectStore extends WireObjectStoreBase {
  /**
   * Get a specific ref by name.
   * @param name - Full ref name (e.g., 'refs/heads/main')
   * @returns The ref, or null if not found
   */
  getRef(name: string): Promise<WireRef | null>

  /**
   * Set/update a ref to point to a SHA.
   * @param name - Full ref name
   * @param sha - SHA-1 hash to point to
   */
  setRef(name: string, sha: string): Promise<void>

  /**
   * Delete a ref.
   * @param name - Full ref name to delete
   */
  deleteRef(name: string): Promise<void>

  /**
   * Store an object in the database.
   * @param sha - The SHA-1 hash of the object
   * @param type - Object type (commit, tree, blob, tag)
   * @param data - Object data
   */
  storeObject(sha: string, type: string, data: Uint8Array): Promise<void>

  /**
   * Check if one commit is an ancestor of another.
   * @param ancestor - Potential ancestor commit SHA
   * @param descendant - Potential descendant commit SHA
   * @returns true if ancestor is reachable from descendant
   */
  isAncestor(ancestor: string, descendant: string): Promise<boolean>
}

/**
 * Object store interface for upload-pack (fetch/clone) operations.
 *
 * @description
 * Provides methods needed for handling fetch/clone requests,
 * extending the base store with reachability checking.
 *
 * @example
 * ```typescript
 * import type { UploadPackObjectStore } from './types/interfaces'
 *
 * async function findObjectsToSend(
 *   store: UploadPackObjectStore,
 *   wants: string[],
 *   haves: string[]
 * ): Promise<string[]> {
 *   const reachable = new Set<string>()
 *   for (const want of wants) {
 *     const objects = await store.getReachableObjects(want)
 *     objects.forEach(obj => reachable.add(obj))
 *   }
 *   return Array.from(reachable)
 * }
 * ```
 */
export interface UploadPackObjectStore extends WireObjectStoreBase {
  /**
   * Get all objects reachable from a given SHA.
   * @param sha - Starting object SHA
   * @param depth - Optional depth limit
   * @returns Array of reachable object SHAs
   */
  getReachableObjects(sha: string, depth?: number): Promise<string[]>
}

// ============================================================================
// Sandbox ObjectStore Interface
// ============================================================================

/**
 * Minimal object store interface for sandbox operations.
 *
 * @description
 * A subset of the ObjectStore interface suitable for use in sandboxed
 * code execution environments. Provides read/write access to objects
 * with controlled capabilities.
 *
 * Note: Uses `putObject` instead of `storeObject` to maintain backwards
 * compatibility with existing sandbox code.
 *
 * @see ObjectStoreProxy in mcp/sandbox/object-store-proxy.ts
 */
export interface SandboxObjectStore {
  /**
   * Get an object by SHA.
   * @param sha - The SHA-1 hash of the object
   * @returns The object type and data, or null if not found
   */
  getObject(sha: string): Promise<{ type: string; data: Uint8Array } | null>

  /**
   * Store an object and return its SHA.
   * @param type - Object type ('blob', 'tree', 'commit', 'tag')
   * @param data - Raw object content
   * @returns The computed SHA-1 hash
   */
  putObject(type: string, data: Uint8Array): Promise<string>

  /**
   * List objects in the store.
   * @param options - Optional filters for type and limit
   * @returns Array of object SHAs
   */
  listObjects(options?: { type?: string; limit?: number }): Promise<string[]>
}

// ============================================================================
// Tree Diff ObjectStore Interface (Re-export from storage)
// ============================================================================

/**
 * ObjectStore specialized for tree diff operations.
 *
 * @description
 * Provides typed accessors for tree and blob objects, optimized for
 * operations that need to traverse and compare directory trees.
 *
 * This is re-exported from types/storage.ts for convenience.
 *
 * @see TreeDiffObjectStore in types/storage.ts
 */
export interface TreeDiffStore {
  /**
   * Get a tree object by SHA.
   * @param sha - 40-character SHA-1 of the tree
   * @returns Parsed TreeObject or null
   */
  getTree(sha: string): Promise<TreeObject | null>

  /**
   * Get blob content by SHA.
   * @param sha - 40-character SHA-1 of the blob
   * @returns Raw content or null
   */
  getBlob(sha: string): Promise<Uint8Array | null>

  /**
   * Check if an object exists.
   * @param sha - 40-character SHA-1 hash
   * @returns True if the object exists
   */
  exists(sha: string): Promise<boolean>
}
