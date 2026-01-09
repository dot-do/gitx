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

// ============================================================================
// Types
// ============================================================================

/**
 * Algorithm to use for similarity computation.
 */
export enum SimilarityAlgorithm {
  /** Fast hash-based comparison using content fingerprints */
  HASH_BASED = 'hash',
  /** Line-by-line comparison using LCS algorithm */
  LINE_BASED = 'line',
  /** Chunk-based comparison using rolling hash (Rabin fingerprint) */
  CHUNK_BASED = 'chunk',
  /** Automatic selection based on content size */
  AUTO = 'auto'
}

/**
 * Options for similarity computation.
 */
export interface SimilarityOptions {
  /** Algorithm to use (default: AUTO) */
  algorithm?: SimilarityAlgorithm
  /** Minimum similarity threshold to consider (0-100, for early termination) */
  minThreshold?: number
  /** Whether to ignore whitespace differences */
  ignoreWhitespace?: boolean
  /** Whether to ignore case differences */
  ignoreCase?: boolean
  /** Chunk size for chunk-based algorithm (default: 64) */
  chunkSize?: number
  /** Maximum content size to analyze (default: 1MB) */
  maxContentSize?: number
}

/**
 * Result of similarity computation.
 */
export interface SimilarityResult {
  /** Similarity percentage (0-100) */
  similarity: number
  /** Algorithm used for computation */
  algorithm: SimilarityAlgorithm
  /** Whether the computation was truncated due to size limits */
  truncated: boolean
  /** Approximate time taken in milliseconds */
  timeMs: number
}

/**
 * Candidate pair for rename/copy detection.
 */
export interface SimilarityCandidate {
  /** Source path (deleted/existing file) */
  sourcePath: string
  /** Source content hash */
  sourceHash: string
  /** Target path (added file) */
  targetPath: string
  /** Target content hash */
  targetHash: string
  /** Computed similarity (0-100) */
  similarity: number
}

// ============================================================================
// Constants
// ============================================================================

/** Default chunk size for rolling hash */
const DEFAULT_CHUNK_SIZE = 64

/** Maximum content size to analyze (1MB) */
const MAX_CONTENT_SIZE = 1024 * 1024

/** Minimum line length to consider as significant */
const MIN_SIGNIFICANT_LINE_LENGTH = 4

/** Prime number for rolling hash computation */
const HASH_PRIME = 31

/** Modulo for hash computation to prevent overflow */
const HASH_MOD = 1e9 + 7

// ============================================================================
// Core Similarity Functions
// ============================================================================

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
export async function computeSimilarity(
  oldContent: Uint8Array,
  newContent: Uint8Array,
  options: SimilarityOptions = {}
): Promise<SimilarityResult> {
  const startTime = performance.now()
  const {
    algorithm = SimilarityAlgorithm.AUTO,
    minThreshold = 0,
    maxContentSize = MAX_CONTENT_SIZE
  } = options

  // Handle edge cases
  if (oldContent.length === 0 && newContent.length === 0) {
    return {
      similarity: 100,
      algorithm: SimilarityAlgorithm.HASH_BASED,
      truncated: false,
      timeMs: performance.now() - startTime
    }
  }

  if (oldContent.length === 0 || newContent.length === 0) {
    return {
      similarity: 0,
      algorithm: SimilarityAlgorithm.HASH_BASED,
      truncated: false,
      timeMs: performance.now() - startTime
    }
  }

  // Check for exact match (same bytes)
  if (arraysEqual(oldContent, newContent)) {
    return {
      similarity: 100,
      algorithm: SimilarityAlgorithm.HASH_BASED,
      truncated: false,
      timeMs: performance.now() - startTime
    }
  }

  // Truncate if too large
  const truncated = oldContent.length > maxContentSize || newContent.length > maxContentSize
  const effectiveOld = truncated ? oldContent.slice(0, maxContentSize) : oldContent
  const effectiveNew = truncated ? newContent.slice(0, maxContentSize) : newContent

  // Select algorithm
  const selectedAlgorithm = algorithm === SimilarityAlgorithm.AUTO
    ? selectAlgorithm(effectiveOld, effectiveNew)
    : algorithm

  let similarity: number

  switch (selectedAlgorithm) {
    case SimilarityAlgorithm.HASH_BASED:
      similarity = computeHashBasedSimilarity(effectiveOld, effectiveNew, options)
      break
    case SimilarityAlgorithm.LINE_BASED:
      similarity = computeLineBasedSimilarity(effectiveOld, effectiveNew, options)
      break
    case SimilarityAlgorithm.CHUNK_BASED:
      similarity = computeChunkBasedSimilarity(effectiveOld, effectiveNew, options)
      break
    default:
      similarity = computeLineBasedSimilarity(effectiveOld, effectiveNew, options)
  }

  return {
    similarity: Math.round(similarity),
    algorithm: selectedAlgorithm,
    truncated,
    timeMs: performance.now() - startTime
  }
}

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
export function computeStringSimilarity(
  oldStr: string,
  newStr: string,
  options: SimilarityOptions = {}
): number {
  const oldContent = new TextEncoder().encode(oldStr)
  const newContent = new TextEncoder().encode(newStr)

  // For synchronous string comparison, use line-based by default
  const algorithm = options.algorithm ?? SimilarityAlgorithm.LINE_BASED

  switch (algorithm) {
    case SimilarityAlgorithm.HASH_BASED:
      return Math.round(computeHashBasedSimilarity(oldContent, newContent, options))
    case SimilarityAlgorithm.CHUNK_BASED:
      return Math.round(computeChunkBasedSimilarity(oldContent, newContent, options))
    case SimilarityAlgorithm.LINE_BASED:
    case SimilarityAlgorithm.AUTO:
    default:
      return Math.round(computeLineBasedSimilarity(oldContent, newContent, options))
  }
}

/**
 * Select the best algorithm based on content characteristics.
 *
 * @param oldContent - Original content
 * @param newContent - New content
 * @returns Selected algorithm
 */
function selectAlgorithm(
  oldContent: Uint8Array,
  newContent: Uint8Array
): SimilarityAlgorithm {
  const totalSize = oldContent.length + newContent.length

  // For small files (< 5KB total), use line-based (most accurate)
  if (totalSize < 5000) {
    return SimilarityAlgorithm.LINE_BASED
  }

  // For medium files (< 50KB total), use chunk-based (good balance)
  if (totalSize < 50000) {
    return SimilarityAlgorithm.CHUNK_BASED
  }

  // For large files, use hash-based (fastest)
  return SimilarityAlgorithm.HASH_BASED
}

// ============================================================================
// Hash-Based Similarity
// ============================================================================

/**
 * Compute hash-based similarity using content fingerprints.
 *
 * @description Fast algorithm that computes fingerprints for fixed-size
 * chunks of content and compares the overlap. Good for large files.
 *
 * @param oldContent - Original content
 * @param newContent - New content
 * @param options - Options
 * @returns Similarity percentage (0-100)
 */
function computeHashBasedSimilarity(
  oldContent: Uint8Array,
  newContent: Uint8Array,
  options: SimilarityOptions = {}
): number {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE

  // Generate fingerprints for both contents
  const oldFingerprints = generateFingerprints(oldContent, chunkSize)
  const newFingerprints = generateFingerprints(newContent, chunkSize)

  if (oldFingerprints.size === 0 && newFingerprints.size === 0) {
    return 100
  }

  if (oldFingerprints.size === 0 || newFingerprints.size === 0) {
    return 0
  }

  // Count matching fingerprints
  let matches = 0
  for (const fp of oldFingerprints) {
    if (newFingerprints.has(fp)) {
      matches++
    }
  }

  // Jaccard similarity
  const union = new Set([...oldFingerprints, ...newFingerprints])
  return (matches / union.size) * 100
}

/**
 * Generate content fingerprints using rolling hash.
 *
 * @param content - Content buffer
 * @param chunkSize - Size of chunks to fingerprint
 * @returns Set of fingerprint hashes
 */
function generateFingerprints(
  content: Uint8Array,
  chunkSize: number
): Set<number> {
  const fingerprints = new Set<number>()

  if (content.length < chunkSize) {
    // For small content, hash the entire thing
    fingerprints.add(hashBytes(content, 0, content.length))
    return fingerprints
  }

  // Use rolling hash for efficiency
  let hash = 0
  let pow = 1

  // Compute initial hash for first chunk
  for (let i = 0; i < chunkSize; i++) {
    hash = (hash * HASH_PRIME + content[i]) % HASH_MOD
    if (i < chunkSize - 1) {
      pow = (pow * HASH_PRIME) % HASH_MOD
    }
  }
  fingerprints.add(hash)

  // Roll through the content
  for (let i = chunkSize; i < content.length; i++) {
    // Remove leading byte, add trailing byte
    hash = ((hash - content[i - chunkSize] * pow % HASH_MOD + HASH_MOD) * HASH_PRIME + content[i]) % HASH_MOD
    fingerprints.add(hash)
  }

  return fingerprints
}

/**
 * Hash a range of bytes.
 */
function hashBytes(content: Uint8Array, start: number, end: number): number {
  let hash = 0
  for (let i = start; i < end; i++) {
    hash = (hash * HASH_PRIME + content[i]) % HASH_MOD
  }
  return hash
}

// ============================================================================
// Line-Based Similarity
// ============================================================================

/**
 * Compute line-based similarity using LCS algorithm.
 *
 * @description Accurate algorithm that compares files line by line
 * and computes the longest common subsequence. Best for text files.
 *
 * @param oldContent - Original content
 * @param newContent - New content
 * @param options - Options
 * @returns Similarity percentage (0-100)
 */
function computeLineBasedSimilarity(
  oldContent: Uint8Array,
  newContent: Uint8Array,
  options: SimilarityOptions = {}
): number {
  const oldStr = new TextDecoder().decode(oldContent)
  const newStr = new TextDecoder().decode(newContent)

  let oldLines = oldStr.split('\n')
  let newLines = newStr.split('\n')

  // Apply normalization options
  if (options.ignoreWhitespace) {
    oldLines = oldLines.map(l => l.trim())
    newLines = newLines.map(l => l.trim())
  }

  if (options.ignoreCase) {
    oldLines = oldLines.map(l => l.toLowerCase())
    newLines = newLines.map(l => l.toLowerCase())
  }

  // Filter out empty/insignificant lines for comparison
  const significantOld = oldLines.filter(l => l.length >= MIN_SIGNIFICANT_LINE_LENGTH)
  const significantNew = newLines.filter(l => l.length >= MIN_SIGNIFICANT_LINE_LENGTH)

  if (significantOld.length === 0 && significantNew.length === 0) {
    return 100
  }

  if (significantOld.length === 0 || significantNew.length === 0) {
    return 0
  }

  // Compute LCS length
  const lcsLength = computeLCSLength(significantOld, significantNew)

  // Similarity based on how much of the content is shared
  const maxLength = Math.max(significantOld.length, significantNew.length)
  return (lcsLength / maxLength) * 100
}

/**
 * Compute the length of the Longest Common Subsequence.
 *
 * @description Uses dynamic programming with space optimization.
 *
 * @param a - First sequence
 * @param b - Second sequence
 * @returns Length of LCS
 */
function computeLCSLength(a: string[], b: string[]): number {
  const m = a.length
  const n = b.length

  // Use two rows for space efficiency
  let prev = new Array(n + 1).fill(0)
  let curr = new Array(n + 1).fill(0)

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        curr[j] = prev[j - 1] + 1
      } else {
        curr[j] = Math.max(prev[j], curr[j - 1])
      }
    }
    // Swap rows
    ;[prev, curr] = [curr, prev]
  }

  return prev[n]
}

// ============================================================================
// Chunk-Based Similarity
// ============================================================================

/**
 * Compute chunk-based similarity using content-defined chunking.
 *
 * @description Uses rolling hash to identify chunk boundaries, then
 * compares chunk hashes. Good balance of speed and accuracy.
 *
 * @param oldContent - Original content
 * @param newContent - New content
 * @param options - Options
 * @returns Similarity percentage (0-100)
 */
function computeChunkBasedSimilarity(
  oldContent: Uint8Array,
  newContent: Uint8Array,
  options: SimilarityOptions = {}
): number {
  // Generate content-defined chunks
  const oldChunks = generateContentChunks(oldContent)
  const newChunks = generateContentChunks(newContent)

  if (oldChunks.length === 0 && newChunks.length === 0) {
    return 100
  }

  if (oldChunks.length === 0 || newChunks.length === 0) {
    return 0
  }

  // Create hash sets for comparison
  const oldChunkSet = new Set(oldChunks)
  const newChunkSet = new Set(newChunks)

  // Count matching chunks
  let matches = 0
  for (const chunk of oldChunkSet) {
    if (newChunkSet.has(chunk)) {
      matches++
    }
  }

  // Weighted by chunk count
  const totalUnique = new Set([...oldChunks, ...newChunks]).size
  return (matches / totalUnique) * 100
}

/**
 * Generate content-defined chunks using Rabin fingerprinting.
 *
 * @description Uses a rolling hash to identify natural chunk boundaries
 * at positions where the hash matches a specific pattern.
 *
 * @param content - Content buffer
 * @returns Array of chunk hashes
 */
function generateContentChunks(content: Uint8Array): number[] {
  const chunks: number[] = []
  const minChunkSize = 32
  const maxChunkSize = 1024
  const targetChunkSize = 256

  // Mask for boundary detection (average chunk size ~256 bytes)
  const mask = (1 << 8) - 1

  let chunkStart = 0
  let hash = 0

  for (let i = 0; i < content.length; i++) {
    hash = (hash * HASH_PRIME + content[i]) % HASH_MOD

    const chunkSize = i - chunkStart

    // Check for chunk boundary
    if ((chunkSize >= minChunkSize && (hash & mask) === 1) || chunkSize >= maxChunkSize) {
      // Hash the chunk
      const chunkHash = hashBytes(content, chunkStart, i + 1)
      chunks.push(chunkHash)
      chunkStart = i + 1
      hash = 0
    }
  }

  // Add remaining content as final chunk
  if (chunkStart < content.length) {
    const chunkHash = hashBytes(content, chunkStart, content.length)
    chunks.push(chunkHash)
  }

  return chunks
}

// ============================================================================
// Rename Detection Optimization
// ============================================================================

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
export async function findRenameCandidates(
  deleted: Map<string, Uint8Array>,
  added: Map<string, Uint8Array>,
  threshold: number = 50,
  options: SimilarityOptions = {}
): Promise<SimilarityCandidate[]> {
  const candidates: SimilarityCandidate[] = []

  // Pre-compute file sizes for quick filtering
  const deletedSizes = new Map<string, number>()
  const addedSizes = new Map<string, number>()

  for (const [path, content] of deleted) {
    deletedSizes.set(path, content.length)
  }
  for (const [path, content] of added) {
    addedSizes.set(path, content.length)
  }

  // Compare each deleted file with each added file
  for (const [deletedPath, deletedContent] of deleted) {
    const deletedSize = deletedSizes.get(deletedPath)!

    for (const [addedPath, addedContent] of added) {
      const addedSize = addedSizes.get(addedPath)!

      // Quick filter: if sizes are too different, skip
      const sizeDiff = Math.abs(deletedSize - addedSize)
      const maxSize = Math.max(deletedSize, addedSize)
      if (maxSize > 0 && (sizeDiff / maxSize) > 0.5) {
        // More than 50% size difference - unlikely to be a rename
        continue
      }

      // Compute similarity
      const result = await computeSimilarity(deletedContent, addedContent, options)

      if (result.similarity >= threshold) {
        candidates.push({
          sourcePath: deletedPath,
          sourceHash: hashBytes(deletedContent, 0, Math.min(40, deletedContent.length)).toString(16),
          targetPath: addedPath,
          targetHash: hashBytes(addedContent, 0, Math.min(40, addedContent.length)).toString(16),
          similarity: result.similarity
        })
      }
    }
  }

  // Sort by similarity descending
  candidates.sort((a, b) => b.similarity - a.similarity)

  return candidates
}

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
export async function findCopyCandidates(
  existing: Map<string, Uint8Array>,
  added: Map<string, Uint8Array>,
  threshold: number = 50,
  options: SimilarityOptions = {}
): Promise<SimilarityCandidate[]> {
  // Copy detection is similar to rename detection but uses existing files
  // instead of deleted files as the source
  return findRenameCandidates(existing, added, threshold, options)
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Check if two Uint8Arrays are equal.
 */
function arraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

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
export function quickSimilarityEstimate(
  oldContent: Uint8Array,
  newContent: Uint8Array
): number {
  // If same size and same first/last bytes, potentially very similar
  if (oldContent.length === newContent.length) {
    if (oldContent.length === 0) return 100

    const sampleSize = Math.min(100, oldContent.length)
    let matches = 0

    // Check first bytes
    for (let i = 0; i < sampleSize; i++) {
      if (oldContent[i] === newContent[i]) matches++
    }

    // Check last bytes
    for (let i = 0; i < sampleSize && i < oldContent.length; i++) {
      const idx = oldContent.length - 1 - i
      if (oldContent[idx] === newContent[idx]) matches++
    }

    return (matches / (sampleSize * 2)) * 100
  }

  // Size-based estimate
  const minSize = Math.min(oldContent.length, newContent.length)
  const maxSize = Math.max(oldContent.length, newContent.length)

  if (maxSize === 0) return 100

  // Maximum possible similarity based on size
  return (minSize / maxSize) * 100
}

/**
 * Get similarity score interpretation.
 *
 * @param similarity - Similarity percentage (0-100)
 * @returns Human-readable interpretation
 */
export function getSimilarityInterpretation(similarity: number): string {
  if (similarity >= 100) return 'identical'
  if (similarity >= 90) return 'nearly identical'
  if (similarity >= 75) return 'very similar'
  if (similarity >= 50) return 'similar'
  if (similarity >= 25) return 'somewhat similar'
  return 'different'
}
