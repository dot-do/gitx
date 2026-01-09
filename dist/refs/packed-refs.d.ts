/**
 * @fileoverview Packed-refs support for Git reference storage
 *
 * This module provides functionality for reading, writing, and managing
 * the packed-refs file, which stores many refs efficiently in a single file.
 *
 * **Key Concepts**:
 * - The packed-refs file stores refs in a space-efficient format
 * - Loose refs (individual files) take precedence over packed refs
 * - Packing refs improves performance for repositories with many refs
 * - The pack-refs command consolidates loose refs into packed-refs
 *
 * @module refs/packed-refs
 *
 * @example
 * ```typescript
 * import { PackedRefsManager, parsePackedRefs, serializePackedRefs } from './refs/packed-refs'
 *
 * // Create manager with filesystem backend
 * const manager = new PackedRefsManager(gitDir)
 *
 * // Pack all refs
 * await manager.packRefs({ all: true })
 *
 * // Pack and prune stale refs
 * await manager.packRefs({ prune: true })
 * ```
 */
import { parsePackedRefs, serializePackedRefs } from './storage';
export { parsePackedRefs, serializePackedRefs };
/**
 * Options for the pack-refs operation.
 *
 * @description
 * Controls which refs are packed and how stale refs are handled.
 */
export interface PackRefsOptions {
    /**
     * Pack all refs, including those already packed.
     * Without this, only loose refs are added to packed-refs.
     */
    all?: boolean;
    /**
     * Remove stale refs from packed-refs file.
     * A ref is stale if there's a corresponding loose ref that overrides it.
     */
    prune?: boolean;
    /**
     * Dry run - show what would be done without actually doing it.
     */
    dryRun?: boolean;
    /**
     * Include tags in packing (default: true).
     */
    includeTags?: boolean;
    /**
     * Include branches in packing (default: true).
     */
    includeBranches?: boolean;
}
/**
 * Result of a pack-refs operation.
 *
 * @description
 * Contains statistics about the packing operation.
 */
export interface PackRefsResult {
    /** Number of refs that were packed */
    packed: number;
    /** Number of refs that were pruned */
    pruned: number;
    /** Total number of refs in packed-refs after operation */
    total: number;
    /** List of ref names that were packed */
    packedRefs: string[];
    /** List of ref names that were pruned */
    prunedRefs: string[];
}
/**
 * Represents a peeled ref (for annotated tags).
 *
 * @description
 * Annotated tags can have a "peeled" value that points to the
 * underlying commit/object.
 */
export interface PeeledRef {
    /** The SHA of the ref itself (tag object for annotated tags) */
    sha: string;
    /** The SHA of the peeled object (the commit the tag points to) */
    peeledSha?: string;
}
/**
 * Backend interface for packed-refs file operations.
 *
 * @description
 * Implement this interface to provide file system access
 * for packed-refs operations.
 */
export interface PackedRefsBackend {
    /**
     * Read the packed-refs file content.
     *
     * @returns The raw content of the packed-refs file, or null if it doesn't exist
     */
    readPackedRefsFile(): Promise<string | null>;
    /**
     * Write the packed-refs file.
     *
     * @param content - The content to write to packed-refs
     */
    writePackedRefsFile(content: string): Promise<void>;
    /**
     * List all loose refs in the refs directory.
     *
     * @returns Array of { name, sha } for all loose refs
     */
    listLooseRefs(): Promise<Array<{
        name: string;
        sha: string;
    }>>;
    /**
     * Delete a loose ref file.
     *
     * @param name - The full ref name (e.g., 'refs/heads/main')
     * @returns True if the file was deleted
     */
    deleteLooseRef(name: string): Promise<boolean>;
    /**
     * Check if a loose ref exists.
     *
     * @param name - The full ref name
     * @returns True if the loose ref exists
     */
    looseRefExists(name: string): Promise<boolean>;
    /**
     * Read a loose ref's SHA.
     *
     * @param name - The full ref name
     * @returns The SHA or null if not found
     */
    readLooseRef(name: string): Promise<string | null>;
}
/**
 * Error thrown when a packed-refs operation fails.
 */
export declare class PackedRefsError extends Error {
    readonly code: PackedRefsErrorCode;
    /**
     * Create a new PackedRefsError.
     *
     * @param message - Human-readable error message
     * @param code - Error code for programmatic handling
     */
    constructor(message: string, code: PackedRefsErrorCode);
}
/**
 * Error codes for packed-refs operations.
 */
export type PackedRefsErrorCode = 'PARSE_ERROR' | 'WRITE_ERROR' | 'LOCK_ERROR' | 'INVALID_FORMAT';
/**
 * Manager for packed-refs file operations.
 *
 * @description
 * Provides a high-level API for managing the packed-refs file,
 * including packing loose refs, pruning stale refs, and reading
 * refs with proper loose/packed precedence.
 *
 * @example
 * ```typescript
 * const manager = new PackedRefsManager(backend)
 *
 * // Read a ref (checks loose first, then packed)
 * const sha = await manager.getRef('refs/heads/main')
 *
 * // Pack all loose refs
 * const result = await manager.packRefs({ all: true })
 * console.log(`Packed ${result.packed} refs`)
 *
 * // Prune stale entries
 * await manager.packRefs({ prune: true })
 * ```
 */
export declare class PackedRefsManager {
    private backend;
    /**
     * Create a new PackedRefsManager.
     *
     * @param backend - The backend for file operations
     */
    constructor(backend: PackedRefsBackend);
    /**
     * Get the packed refs map.
     *
     * @description
     * Reads and parses the packed-refs file.
     *
     * @returns Map of ref names to SHA values
     */
    getPackedRefs(): Promise<Map<string, string>>;
    /**
     * Get the packed refs with peeled information.
     *
     * @description
     * Reads packed-refs and includes peeled SHA for annotated tags.
     *
     * @returns Map of ref names to PeeledRef objects
     */
    getPackedRefsWithPeeled(): Promise<Map<string, PeeledRef>>;
    /**
     * Get a ref by name, respecting loose/packed precedence.
     *
     * @description
     * Loose refs take precedence over packed refs. This method
     * checks for a loose ref first, then falls back to packed.
     *
     * @param name - Full ref name
     * @returns The SHA or null if not found
     *
     * @example
     * ```typescript
     * const sha = await manager.getRef('refs/heads/main')
     * if (sha) {
     *   console.log(`main is at ${sha}`)
     * }
     * ```
     */
    getRef(name: string): Promise<string | null>;
    /**
     * Check if a ref exists (loose or packed).
     *
     * @param name - Full ref name
     * @returns True if the ref exists
     */
    refExists(name: string): Promise<boolean>;
    /**
     * Pack loose refs into the packed-refs file.
     *
     * @description
     * Consolidates loose ref files into the packed-refs file.
     * By default, only packs refs that are not already in packed-refs.
     * With --all, repacks everything. With --prune, removes stale entries.
     *
     * @param options - Pack options
     * @returns Result with statistics
     *
     * @example
     * ```typescript
     * // Pack all loose refs
     * const result = await manager.packRefs()
     * console.log(`Packed ${result.packed} refs`)
     *
     * // Pack and prune
     * const result = await manager.packRefs({ all: true, prune: true })
     * console.log(`Packed ${result.packed}, pruned ${result.pruned}`)
     * ```
     */
    packRefs(options?: PackRefsOptions): Promise<PackRefsResult>;
    /**
     * Remove a ref from the packed-refs file.
     *
     * @description
     * Removes a single ref from packed-refs. Used when deleting
     * a ref that was packed.
     *
     * @param name - Full ref name to remove
     * @returns True if the ref was removed
     */
    removePackedRef(name: string): Promise<boolean>;
    /**
     * Add or update a ref in the packed-refs file.
     *
     * @description
     * Updates a single ref in packed-refs without full repacking.
     *
     * @param name - Full ref name
     * @param sha - SHA to store
     */
    updatePackedRef(name: string, sha: string): Promise<void>;
}
/**
 * Parse packed-refs content with peeled information.
 *
 * @description
 * Extended parsing that includes peeled SHA for annotated tags.
 * The peeled SHA appears on a line starting with ^ immediately
 * after the tag ref line.
 *
 * @param content - Raw packed-refs file content
 * @returns Map of ref names to PeeledRef objects
 *
 * @example
 * ```typescript
 * const content = `# pack-refs with: peeled
 * abc123 refs/tags/v1.0.0
 * ^def456
 * `
 * const refs = parsePackedRefsWithPeeled(content)
 * const tag = refs.get('refs/tags/v1.0.0')
 * console.log(tag.sha)       // 'abc123' (tag object)
 * console.log(tag.peeledSha) // 'def456' (underlying commit)
 * ```
 */
export declare function parsePackedRefsWithPeeled(content: string): Map<string, PeeledRef>;
/**
 * Serialize refs to packed-refs format with peeled information.
 *
 * @description
 * Creates packed-refs content including peeled SHA for annotated tags.
 *
 * @param refs - Map of ref names to PeeledRef objects
 * @returns Packed-refs file content
 *
 * @example
 * ```typescript
 * const refs = new Map([
 *   ['refs/tags/v1.0.0', { sha: 'abc123', peeledSha: 'def456' }]
 * ])
 * const content = serializePackedRefsWithPeeled(refs)
 * ```
 */
export declare function serializePackedRefsWithPeeled(refs: Map<string, PeeledRef>): string;
/**
 * Check if packed-refs file has a specific header trait.
 *
 * @description
 * The packed-refs header can indicate various traits like 'peeled',
 * 'fully-peeled', 'sorted'. This checks for a specific trait.
 *
 * @param content - Raw packed-refs content
 * @param trait - Trait to check for (e.g., 'peeled', 'sorted')
 * @returns True if the trait is present
 *
 * @example
 * ```typescript
 * const content = '# pack-refs with: peeled fully-peeled sorted\n...'
 * hasPackedRefsTrait(content, 'sorted') // true
 * hasPackedRefsTrait(content, 'custom') // false
 * ```
 */
export declare function hasPackedRefsTrait(content: string, trait: string): boolean;
/**
 * Get the packed-refs header traits.
 *
 * @param content - Raw packed-refs content
 * @returns Array of trait strings
 */
export declare function getPackedRefsTraits(content: string): string[];
//# sourceMappingURL=packed-refs.d.ts.map