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
import { parsePackedRefs, serializePackedRefs, isValidSha } from './storage';
// Re-export parsing functions for convenience
export { parsePackedRefs, serializePackedRefs };
/**
 * Error thrown when a packed-refs operation fails.
 */
export class PackedRefsError extends Error {
    code;
    /**
     * Create a new PackedRefsError.
     *
     * @param message - Human-readable error message
     * @param code - Error code for programmatic handling
     */
    constructor(message, code) {
        super(message);
        this.code = code;
        this.name = 'PackedRefsError';
    }
}
// ============================================================================
// PackedRefsManager Class
// ============================================================================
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
export class PackedRefsManager {
    backend;
    /**
     * Create a new PackedRefsManager.
     *
     * @param backend - The backend for file operations
     */
    constructor(backend) {
        this.backend = backend;
    }
    /**
     * Get the packed refs map.
     *
     * @description
     * Reads and parses the packed-refs file.
     *
     * @returns Map of ref names to SHA values
     */
    async getPackedRefs() {
        const content = await this.backend.readPackedRefsFile();
        if (!content) {
            return new Map();
        }
        return parsePackedRefs(content);
    }
    /**
     * Get the packed refs with peeled information.
     *
     * @description
     * Reads packed-refs and includes peeled SHA for annotated tags.
     *
     * @returns Map of ref names to PeeledRef objects
     */
    async getPackedRefsWithPeeled() {
        const content = await this.backend.readPackedRefsFile();
        if (!content) {
            return new Map();
        }
        return parsePackedRefsWithPeeled(content);
    }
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
    async getRef(name) {
        // Check loose ref first (loose takes precedence)
        const looseSha = await this.backend.readLooseRef(name);
        if (looseSha) {
            return looseSha;
        }
        // Fall back to packed ref
        const packed = await this.getPackedRefs();
        return packed.get(name) ?? null;
    }
    /**
     * Check if a ref exists (loose or packed).
     *
     * @param name - Full ref name
     * @returns True if the ref exists
     */
    async refExists(name) {
        const sha = await this.getRef(name);
        return sha !== null;
    }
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
    async packRefs(options = {}) {
        const { all = false, prune = false, dryRun = false, includeTags = true, includeBranches = true } = options;
        // Get current packed refs
        const currentPacked = await this.getPackedRefs();
        // Get all loose refs
        const looseRefs = await this.backend.listLooseRefs();
        // Filter refs to pack
        const refsToPack = looseRefs.filter(ref => {
            // Skip HEAD (never packed)
            if (ref.name === 'HEAD') {
                return false;
            }
            // Filter by type
            if (!includeBranches && ref.name.startsWith('refs/heads/')) {
                return false;
            }
            if (!includeTags && ref.name.startsWith('refs/tags/')) {
                return false;
            }
            // If not --all, only pack refs not already in packed-refs
            if (!all && currentPacked.has(ref.name)) {
                return false;
            }
            return true;
        });
        // Build new packed refs map
        const newPacked = new Map();
        // Start with existing packed refs (unless --all, which rebuilds)
        if (!all) {
            currentPacked.forEach((sha, name) => {
                newPacked.set(name, sha);
            });
        }
        // Add/update refs from loose
        const packedRefs = [];
        for (const ref of refsToPack) {
            if (!newPacked.has(ref.name) || newPacked.get(ref.name) !== ref.sha) {
                packedRefs.push(ref.name);
            }
            newPacked.set(ref.name, ref.sha);
        }
        // If --all, also include loose refs that were already packed (to update values)
        if (all) {
            for (const ref of looseRefs) {
                if (ref.name === 'HEAD')
                    continue;
                if (!includeBranches && ref.name.startsWith('refs/heads/'))
                    continue;
                if (!includeTags && ref.name.startsWith('refs/tags/'))
                    continue;
                if (!packedRefs.includes(ref.name)) {
                    packedRefs.push(ref.name);
                }
                newPacked.set(ref.name, ref.sha);
            }
        }
        // Prune stale refs if requested
        const prunedRefs = [];
        if (prune) {
            // A packed ref is stale if there's no corresponding loose ref
            // and the SHA doesn't match any existing object
            // For simplicity, we just remove packed refs that have a different
            // value in loose refs (the loose ref takes precedence anyway)
            const entries = Array.from(currentPacked.entries());
            for (const [name, packedSha] of entries) {
                const looseSha = await this.backend.readLooseRef(name);
                if (looseSha && looseSha !== packedSha) {
                    // Loose ref exists with different value - packed entry is stale
                    newPacked.delete(name);
                    prunedRefs.push(name);
                }
            }
        }
        // Write the new packed-refs file
        if (!dryRun) {
            const content = serializePackedRefs(newPacked);
            await this.backend.writePackedRefsFile(content);
        }
        return {
            packed: packedRefs.length,
            pruned: prunedRefs.length,
            total: newPacked.size,
            packedRefs,
            prunedRefs
        };
    }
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
    async removePackedRef(name) {
        const packed = await this.getPackedRefs();
        if (!packed.has(name)) {
            return false;
        }
        packed.delete(name);
        const content = serializePackedRefs(packed);
        await this.backend.writePackedRefsFile(content);
        return true;
    }
    /**
     * Add or update a ref in the packed-refs file.
     *
     * @description
     * Updates a single ref in packed-refs without full repacking.
     *
     * @param name - Full ref name
     * @param sha - SHA to store
     */
    async updatePackedRef(name, sha) {
        if (!isValidSha(sha)) {
            throw new PackedRefsError(`Invalid SHA: ${sha}`, 'INVALID_FORMAT');
        }
        const packed = await this.getPackedRefs();
        packed.set(name, sha);
        const content = serializePackedRefs(packed);
        await this.backend.writePackedRefsFile(content);
    }
}
// ============================================================================
// Parsing Functions
// ============================================================================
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
export function parsePackedRefsWithPeeled(content) {
    const refs = new Map();
    if (!content) {
        return refs;
    }
    const lines = content.split(/\r?\n/);
    let lastRefName = null;
    for (const line of lines) {
        const trimmed = line.trim();
        // Skip empty lines
        if (!trimmed) {
            continue;
        }
        // Skip comment lines
        if (trimmed.startsWith('#')) {
            continue;
        }
        // Handle peeled entries (lines starting with ^)
        if (trimmed.startsWith('^')) {
            if (lastRefName) {
                const peeledSha = trimmed.slice(1).trim();
                const existing = refs.get(lastRefName);
                if (existing) {
                    existing.peeledSha = peeledSha;
                }
            }
            continue;
        }
        // Parse "sha refname" format
        const spaceIndex = trimmed.indexOf(' ');
        if (spaceIndex > 0) {
            const sha = trimmed.slice(0, spaceIndex);
            const refName = trimmed.slice(spaceIndex + 1);
            refs.set(refName, { sha });
            lastRefName = refName;
        }
    }
    return refs;
}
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
export function serializePackedRefsWithPeeled(refs) {
    const lines = ['# pack-refs with: peeled fully-peeled sorted'];
    // Sort refs alphabetically
    const sortedRefs = Array.from(refs.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    for (const [refName, ref] of sortedRefs) {
        lines.push(`${ref.sha} ${refName}`);
        if (ref.peeledSha) {
            lines.push(`^${ref.peeledSha}`);
        }
    }
    return lines.join('\n') + '\n';
}
// ============================================================================
// Convenience Functions
// ============================================================================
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
export function hasPackedRefsTrait(content, trait) {
    const firstLine = content.split('\n')[0];
    if (!firstLine.startsWith('# pack-refs with:')) {
        return false;
    }
    return firstLine.includes(trait);
}
/**
 * Get the packed-refs header traits.
 *
 * @param content - Raw packed-refs content
 * @returns Array of trait strings
 */
export function getPackedRefsTraits(content) {
    const firstLine = content.split('\n')[0];
    const match = firstLine.match(/^# pack-refs with:\s*(.*)$/);
    if (!match) {
        return [];
    }
    return match[1].trim().split(/\s+/);
}
//# sourceMappingURL=packed-refs.js.map