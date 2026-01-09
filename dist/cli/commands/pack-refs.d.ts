/**
 * @fileoverview gitx pack-refs command
 *
 * This module implements the `gitx pack-refs` command which packs
 * loose refs into the packed-refs file for better performance.
 *
 * @module cli/commands/pack-refs
 *
 * @example
 * ```bash
 * # Pack all refs
 * gitx pack-refs --all
 *
 * # Pack and prune stale refs
 * gitx pack-refs --prune
 *
 * # Dry run to see what would be done
 * gitx pack-refs --all --dry-run
 * ```
 */
import type { CommandContext } from '../index';
import { PackedRefsBackend, PackRefsOptions } from '../../refs/packed-refs';
/**
 * Options for the pack-refs command.
 */
export interface PackRefsCommandOptions {
    /** Pack all refs, including those already packed */
    all?: boolean;
    /** Remove stale packed refs */
    prune?: boolean;
    /** Dry run - show what would be done */
    dryRun?: boolean;
    /** Quiet mode */
    quiet?: boolean;
}
/**
 * Handler for the gitx pack-refs command.
 *
 * @param ctx - Command context with cwd, args, options
 * @throws Error if not in a git repository
 */
export declare function packRefsCommand(ctx: CommandContext): Promise<void>;
/**
 * Create a file system backend for packed-refs operations.
 *
 * @param gitDir - Path to the .git directory
 * @returns PackedRefsBackend implementation
 */
export declare function createFileSystemBackend(gitDir: string): PackedRefsBackend;
/**
 * Pack refs in a repository.
 *
 * @param gitDir - Path to the .git directory
 * @param options - Pack options
 * @returns Pack result with statistics
 *
 * @example
 * ```typescript
 * const result = await packRefs('/path/to/.git', { all: true })
 * console.log(`Packed ${result.packed} refs`)
 * ```
 */
export declare function packRefs(gitDir: string, options?: PackRefsOptions): Promise<{
    packed: number;
    pruned: number;
    total: number;
    packedRefs: string[];
    prunedRefs: string[];
}>;
/**
 * Read packed refs from a repository.
 *
 * @param gitDir - Path to the .git directory
 * @returns Map of ref names to SHA values
 *
 * @example
 * ```typescript
 * const refs = await readPackedRefs('/path/to/.git')
 * for (const [name, sha] of refs) {
 *   console.log(`${name} -> ${sha}`)
 * }
 * ```
 */
export declare function readPackedRefs(gitDir: string): Promise<Map<string, string>>;
/**
 * Write packed refs to a repository.
 *
 * @param gitDir - Path to the .git directory
 * @param refs - Map of ref names to SHA values
 *
 * @example
 * ```typescript
 * const refs = new Map([
 *   ['refs/heads/main', 'abc123...'],
 *   ['refs/tags/v1.0.0', 'def456...']
 * ])
 * await writePackedRefs('/path/to/.git', refs)
 * ```
 */
export declare function writePackedRefs(gitDir: string, refs: Map<string, string>): Promise<void>;
//# sourceMappingURL=pack-refs.d.ts.map