/**
 * @fileoverview Content Similarity Detection for Rename/Copy Detection
 *
 * This module provides content-based similarity detection algorithms for
 * identifying renamed and copied files in diffs. It implements multiple
 * strategies for computing similarity:
 *
 * - Hash-based similarity using content fingerprints (fast)
 * - Line-based similarity using LCS (balanced)
 * - Chunk-based similarity using rolling hash (accurate)
 *
 * ## Usage Example
 *
 * ```typescript
 * import { computeSimilarity, SimilarityAlgorithm } from './core/similarity'
 *
 * const similarity = await computeSimilarity(
 *   oldContent,
 *   newContent,
 *   { algorithm: SimilarityAlgorithm.LINE_BASED }
 * )
 *
 * if (similarity >= 50) {
 *   console.log('Files are likely renamed/copied')
 * }
 * ```
 *
 * @module core/similarity
 */
/**
 * Algorithm to use for similarity computation.
 */
export declare enum SimilarityAlgorithm {
    /** Fast hash-based comparison using content fingerprints */
    HASH_BASED = "hash",
    /** Line-by-line comparison using LCS algorithm */
    LINE_BASED = "line",
    /** Chunk-based comparison using rolling hash (Rabin fingerprint) */
    CHUNK_BASED = "chunk",
    /** Automatic selection based on content size */
    AUTO = "auto"
}
/**
 * Options for similarity computation.
 */
export interface SimilarityOptions {
    /** Algorithm to use (default: AUTO) */
    algorithm?: SimilarityAlgorithm;
    /** Minimum similarity threshold to consider (0-100, for early termination) */
    minThreshold?: number;
    /** Whether to ignore whitespace differences */
    ignoreWhitespace?: boolean;
    /** Whether to ignore case differences */
    ignoreCase?: boolean;
    /** Chunk size for chunk-based algorithm (default: 64) */
    chunkSize?: number;
    /** Maximum content size to analyze (default: 1MB) */
    maxContentSize?: number;
}
/**
 * Result of similarity computation.
 */
export interface SimilarityResult {
    /** Similarity percentage (0-100) */
    similarity: number;
    /** Algorithm used for computation */
    algorithm: SimilarityAlgorithm;
    /** Whether the computation was truncated due to size limits */
    truncated: boolean;
    /** Approximate time taken in milliseconds */
    timeMs: number;
}
/**
 * Candidate pair for rename/copy detection.
 */
export interface SimilarityCandidate {
    /** Source path (deleted/existing file) */
    sourcePath: string;
    /** Source content hash */
    sourceHash: string;
    /** Target path (added file) */
    targetPath: string;
    /** Target content hash */
    targetHash: string;
    /** Computed similarity (0-100) */
    similarity: number;
}
/**
 * Compute similarity between two content buffers.
 *
 * @description Main entry point for similarity computation. Automatically
 * selects the best algorithm based on content characteristics if AUTO is
 * specified.
 *
 * @param oldContent - Original content as Uint8Array
 * @param newContent - New content as Uint8Array
 * @param options - Computation options
 * @returns Promise resolving to SimilarityResult
 *
 * @example
 * const result = await computeSimilarity(oldBytes, newBytes)
 * console.log(`${result.similarity}% similar using ${result.algorithm}`)
 */
export declare function computeSimilarity(oldContent: Uint8Array, newContent: Uint8Array, options?: SimilarityOptions): Promise<SimilarityResult>;
/**
 * Compute similarity between two strings.
 *
 * @description Convenience wrapper for string-based similarity computation.
 *
 * @param oldStr - Original string content
 * @param newStr - New string content
 * @param options - Computation options
 * @returns Similarity percentage (0-100)
 *
 * @example
 * const similarity = computeStringSimilarity('hello world', 'hello there')
 */
export declare function computeStringSimilarity(oldStr: string, newStr: string, options?: SimilarityOptions): number;
/**
 * Find the best rename candidates from a set of deleted and added files.
 *
 * @description Efficiently finds potential rename pairs by first filtering
 * by file size, then computing detailed similarity only for promising pairs.
 *
 * @param deleted - Map of deleted file paths to their content
 * @param added - Map of added file paths to their content
 * @param threshold - Minimum similarity threshold (0-100)
 * @param options - Similarity computation options
 * @returns Array of candidate pairs sorted by similarity (descending)
 *
 * @example
 * const candidates = await findRenameCandidates(deletedFiles, addedFiles, 50)
 * for (const candidate of candidates) {
 *   console.log(`${candidate.sourcePath} -> ${candidate.targetPath}: ${candidate.similarity}%`)
 * }
 */
export declare function findRenameCandidates(deleted: Map<string, Uint8Array>, added: Map<string, Uint8Array>, threshold?: number, options?: SimilarityOptions): Promise<SimilarityCandidate[]>;
/**
 * Find copy candidates from existing files and added files.
 *
 * @description Similar to findRenameCandidates but for copy detection.
 * Checks if any added file is a copy of an existing file.
 *
 * @param existing - Map of existing file paths to their content
 * @param added - Map of added file paths to their content
 * @param threshold - Minimum similarity threshold (0-100)
 * @param options - Similarity computation options
 * @returns Array of candidate pairs sorted by similarity (descending)
 */
export declare function findCopyCandidates(existing: Map<string, Uint8Array>, added: Map<string, Uint8Array>, threshold?: number, options?: SimilarityOptions): Promise<SimilarityCandidate[]>;
/**
 * Quick similarity estimate for filtering.
 *
 * @description Fast heuristic to quickly filter out pairs that are
 * unlikely to be similar. Uses file size and first/last bytes.
 *
 * @param oldContent - Original content
 * @param newContent - New content
 * @returns Estimated maximum possible similarity (0-100)
 */
export declare function quickSimilarityEstimate(oldContent: Uint8Array, newContent: Uint8Array): number;
/**
 * Get similarity score interpretation.
 *
 * @param similarity - Similarity percentage (0-100)
 * @returns Human-readable interpretation
 */
export declare function getSimilarityInterpretation(similarity: number): string;
//# sourceMappingURL=similarity.d.ts.map