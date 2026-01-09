/**
 * @fileoverview Patience Diff Algorithm Implementation
 *
 * This module implements the Patience diff algorithm, which produces more
 * human-readable diffs by identifying unique matching lines as anchors.
 * The algorithm works by:
 *
 * 1. Finding unique lines that appear exactly once in both sequences
 * 2. Using the Longest Increasing Subsequence (LIS) to find matching anchors
 * 3. Recursively diffing between anchor points
 *
 * This approach produces diffs that align better with logical code structure,
 * such as function boundaries and block delimiters.
 *
 * ## Features
 *
 * - Better alignment on unique anchor lines (function signatures, class definitions)
 * - More readable diffs for code with moved blocks
 * - Compatible with standard diff output format
 * - Configurable fallback to LCS for non-unique regions
 *
 * ## Usage Example
 *
 * ```typescript
 * import { computePatienceDiff, formatPatienceDiff } from './ops/patience-diff'
 *
 * const oldLines = ['a', 'b', 'c', 'd', 'e']
 * const newLines = ['a', 'x', 'b', 'c', 'e']
 *
 * const diff = computePatienceDiff(oldLines, newLines)
 * console.log(formatPatienceDiff(diff))
 * ```
 *
 * @module ops/patience-diff
 */
/**
 * Represents a single operation in the diff output.
 *
 * @property type - The type of diff operation: 'equal', 'insert', or 'delete'
 * @property oldStart - Start index in old sequence (for 'equal' and 'delete')
 * @property oldEnd - End index in old sequence (exclusive)
 * @property newStart - Start index in new sequence (for 'equal' and 'insert')
 * @property newEnd - End index in new sequence (exclusive)
 * @property lines - The actual lines involved in this operation
 */
export interface DiffOp {
    type: 'equal' | 'insert' | 'delete';
    oldStart: number;
    oldEnd: number;
    newStart: number;
    newEnd: number;
    lines: string[];
}
/**
 * Result of a patience diff computation.
 *
 * @property ops - Array of diff operations
 * @property oldLines - Original old lines array
 * @property newLines - Original new lines array
 */
export interface PatienceDiffResult {
    ops: DiffOp[];
    oldLines: string[];
    newLines: string[];
}
/**
 * Options for the patience diff algorithm.
 *
 * @property ignoreWhitespace - Ignore leading/trailing whitespace when matching
 * @property ignoreCase - Case-insensitive matching
 * @property fallbackToLCS - Use LCS for regions without unique anchors (default: true)
 */
export interface PatienceDiffOptions {
    ignoreWhitespace?: boolean;
    ignoreCase?: boolean;
    fallbackToLCS?: boolean;
}
/**
 * A unified diff hunk.
 */
export interface DiffHunk {
    oldStart: number;
    oldCount: number;
    newStart: number;
    newCount: number;
    lines: DiffLine[];
}
/**
 * A single line in a diff hunk.
 */
export interface DiffLine {
    type: 'context' | 'addition' | 'deletion';
    content: string;
    oldLineNo?: number;
    newLineNo?: number;
}
/**
 * Compute the patience diff between two arrays of lines.
 *
 * The patience diff algorithm works as follows:
 * 1. Find unique lines that appear exactly once in both old and new sequences
 * 2. Find the Longest Increasing Subsequence (LIS) of matching unique lines
 * 3. Use these as anchors and recursively diff between them
 *
 * @param oldLines - Array of lines from the old content
 * @param newLines - Array of lines from the new content
 * @param options - Optional configuration for the diff
 * @returns PatienceDiffResult with diff operations
 *
 * @example
 * const result = computePatienceDiff(
 *   ['function foo() {', '  return 1;', '}'],
 *   ['function foo() {', '  return 2;', '}']
 * )
 */
export declare function computePatienceDiff(oldLines: string[], newLines: string[], options?: PatienceDiffOptions): PatienceDiffResult;
/**
 * Convert patience diff result to unified diff hunks.
 *
 * @param result - The patience diff result
 * @param contextLines - Number of context lines (default: 3)
 * @returns Array of DiffHunk objects
 *
 * @example
 * const hunks = toUnifiedDiff(result, { contextLines: 3 })
 * for (const hunk of hunks) {
 *   console.log(formatHunkHeader(hunk))
 * }
 */
export declare function toUnifiedDiff(result: PatienceDiffResult, options?: {
    contextLines?: number;
}): DiffHunk[];
/**
 * Format patience diff result as a string.
 *
 * @param result - The patience diff result
 * @param options - Formatting options
 * @returns Formatted diff string
 *
 * @example
 * const diffString = formatPatienceDiff(result)
 * console.log(diffString)
 */
export declare function formatPatienceDiff(result: PatienceDiffResult, options?: {
    contextLines?: number;
}): string;
/**
 * Compute patience diff between two content strings.
 *
 * @param oldContent - Original content string
 * @param newContent - New content string
 * @param options - Diff options
 * @returns Array of DiffHunk objects
 *
 * @example
 * const hunks = computePatienceUnifiedDiff(
 *   'line1\nline2\nline3',
 *   'line1\nmodified\nline3'
 * )
 */
export declare function computePatienceUnifiedDiff(oldContent: string, newContent: string, options?: PatienceDiffOptions & {
    context?: number;
}): DiffHunk[];
/**
 * Check if patience diff would produce better results than LCS.
 *
 * Returns true if the content has unique anchor lines that patience
 * diff can use effectively.
 *
 * @param oldContent - Original content
 * @param newContent - New content
 * @returns true if patience diff is recommended
 */
export declare function shouldUsePatienceDiff(oldContent: string, newContent: string): boolean;
//# sourceMappingURL=patience-diff.d.ts.map