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

// ============================================================================
// Types
// ============================================================================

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
  type: 'equal' | 'insert' | 'delete'
  oldStart: number
  oldEnd: number
  newStart: number
  newEnd: number
  lines: string[]
}

/**
 * Result of a patience diff computation.
 *
 * @property ops - Array of diff operations
 * @property oldLines - Original old lines array
 * @property newLines - Original new lines array
 */
export interface PatienceDiffResult {
  ops: DiffOp[]
  oldLines: string[]
  newLines: string[]
}

/**
 * Options for the patience diff algorithm.
 *
 * @property ignoreWhitespace - Ignore leading/trailing whitespace when matching
 * @property ignoreCase - Case-insensitive matching
 * @property fallbackToLCS - Use LCS for regions without unique anchors (default: true)
 */
export interface PatienceDiffOptions {
  ignoreWhitespace?: boolean
  ignoreCase?: boolean
  fallbackToLCS?: boolean
}

/**
 * A unified diff hunk.
 */
export interface DiffHunk {
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
  lines: DiffLine[]
}

/**
 * A single line in a diff hunk.
 */
export interface DiffLine {
  type: 'context' | 'addition' | 'deletion'
  content: string
  oldLineNo?: number
  newLineNo?: number
}

// ============================================================================
// Core Algorithm
// ============================================================================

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
export function computePatienceDiff(
  oldLines: string[],
  newLines: string[],
  options: PatienceDiffOptions = {}
): PatienceDiffResult {
  const { fallbackToLCS = true } = options

  const ops: DiffOp[] = []

  // Normalize lines if options specify
  const normalizeFunc = createNormalizer(options)

  // Recursively compute diff using patience algorithm
  patienceDiffRecursive(
    oldLines, 0, oldLines.length,
    newLines, 0, newLines.length,
    ops,
    normalizeFunc,
    fallbackToLCS
  )

  // Sort operations by position
  ops.sort((a, b) => {
    if (a.oldStart !== b.oldStart) return a.oldStart - b.oldStart
    if (a.newStart !== b.newStart) return a.newStart - b.newStart
    // Deletions before insertions at same position
    if (a.type === 'delete' && b.type === 'insert') return -1
    if (a.type === 'insert' && b.type === 'delete') return 1
    return 0
  })

  return { ops, oldLines, newLines }
}

/**
 * Create a line normalizer function based on options.
 */
function createNormalizer(
  options: PatienceDiffOptions
): (line: string) => string {
  return (line: string) => {
    let normalized = line
    if (options.ignoreWhitespace) {
      normalized = normalized.trim()
    }
    if (options.ignoreCase) {
      normalized = normalized.toLowerCase()
    }
    return normalized
  }
}

/**
 * Recursive patience diff implementation.
 */
function patienceDiffRecursive(
  oldLines: string[], oldStart: number, oldEnd: number,
  newLines: string[], newStart: number, newEnd: number,
  ops: DiffOp[],
  normalize: (line: string) => string,
  fallbackToLCS: boolean
): void {
  // Base case: empty ranges
  if (oldStart >= oldEnd && newStart >= newEnd) {
    return
  }

  // All old lines deleted
  if (oldStart >= oldEnd) {
    ops.push({
      type: 'insert',
      oldStart,
      oldEnd: oldStart,
      newStart,
      newEnd,
      lines: newLines.slice(newStart, newEnd)
    })
    return
  }

  // All new lines deleted
  if (newStart >= newEnd) {
    ops.push({
      type: 'delete',
      oldStart,
      oldEnd,
      newStart,
      newEnd: newStart,
      lines: oldLines.slice(oldStart, oldEnd)
    })
    return
  }

  // Step 1: Find unique lines in both sequences
  const uniqueMatches = findUniqueMatches(
    oldLines, oldStart, oldEnd,
    newLines, newStart, newEnd,
    normalize
  )

  // If no unique matches, fall back to LCS or simple diff
  if (uniqueMatches.length === 0) {
    if (fallbackToLCS) {
      lcsDiff(
        oldLines, oldStart, oldEnd,
        newLines, newStart, newEnd,
        ops,
        normalize
      )
    } else {
      // Simple: delete all old, insert all new
      if (oldStart < oldEnd) {
        ops.push({
          type: 'delete',
          oldStart,
          oldEnd,
          newStart,
          newEnd: newStart,
          lines: oldLines.slice(oldStart, oldEnd)
        })
      }
      if (newStart < newEnd) {
        ops.push({
          type: 'insert',
          oldStart: oldEnd,
          oldEnd,
          newStart,
          newEnd,
          lines: newLines.slice(newStart, newEnd)
        })
      }
    }
    return
  }

  // Step 2: Find LIS of unique matches (patience sorting)
  const lis = longestIncreasingSubsequence(uniqueMatches)

  // Step 3: Use LIS as anchors and recurse
  let prevOldIdx = oldStart
  let prevNewIdx = newStart

  for (const match of lis) {
    const [oldIdx, newIdx] = match

    // Recurse on the gap before this anchor
    if (prevOldIdx < oldIdx || prevNewIdx < newIdx) {
      patienceDiffRecursive(
        oldLines, prevOldIdx, oldIdx,
        newLines, prevNewIdx, newIdx,
        ops, normalize, fallbackToLCS
      )
    }

    // This anchor is an equal line
    ops.push({
      type: 'equal',
      oldStart: oldIdx,
      oldEnd: oldIdx + 1,
      newStart: newIdx,
      newEnd: newIdx + 1,
      lines: [oldLines[oldIdx]]
    })

    prevOldIdx = oldIdx + 1
    prevNewIdx = newIdx + 1
  }

  // Recurse on remaining lines after last anchor
  if (prevOldIdx < oldEnd || prevNewIdx < newEnd) {
    patienceDiffRecursive(
      oldLines, prevOldIdx, oldEnd,
      newLines, prevNewIdx, newEnd,
      ops, normalize, fallbackToLCS
    )
  }
}

/**
 * Find lines that appear exactly once in both sequences.
 * Returns array of [oldIndex, newIndex] pairs.
 */
function findUniqueMatches(
  oldLines: string[], oldStart: number, oldEnd: number,
  newLines: string[], newStart: number, newEnd: number,
  normalize: (line: string) => string
): Array<[number, number]> {
  // Count occurrences in old sequence
  const oldCounts = new Map<string, { count: number; index: number }>()
  for (let i = oldStart; i < oldEnd; i++) {
    const key = normalize(oldLines[i])
    const entry = oldCounts.get(key)
    if (entry) {
      entry.count++
    } else {
      oldCounts.set(key, { count: 1, index: i })
    }
  }

  // Count occurrences in new sequence
  const newCounts = new Map<string, { count: number; index: number }>()
  for (let i = newStart; i < newEnd; i++) {
    const key = normalize(newLines[i])
    const entry = newCounts.get(key)
    if (entry) {
      entry.count++
    } else {
      newCounts.set(key, { count: 1, index: i })
    }
  }

  // Find lines unique in both
  const matches: Array<[number, number]> = []
  const oldCountEntries = Array.from(oldCounts.entries())
  for (const [key, oldEntry] of oldCountEntries) {
    if (oldEntry.count !== 1) continue

    const newEntry = newCounts.get(key)
    if (!newEntry || newEntry.count !== 1) continue

    matches.push([oldEntry.index, newEntry.index])
  }

  // Sort by old index (for LIS computation)
  matches.sort((a, b) => a[0] - b[0])

  return matches
}

/**
 * Card type for patience sorting LIS algorithm
 */
interface PileCard {
  value: number
  match: [number, number]
  prev: PileCard | null
}

/**
 * Find the Longest Increasing Subsequence of matches.
 * Uses patience sorting algorithm for O(n log n) complexity.
 *
 * Input: array of [oldIndex, newIndex] pairs sorted by oldIndex
 * Output: LIS based on newIndex values
 */
function longestIncreasingSubsequence(
  matches: Array<[number, number]>
): Array<[number, number]> {
  if (matches.length === 0) return []
  if (matches.length === 1) return [matches[0]]

  // Patience sorting: maintain piles with top cards
  // Each pile represents a possible ending value at that length
  const piles: PileCard[][] = []

  for (const match of matches) {
    const newIdx = match[1]

    // Binary search for the leftmost pile with top >= newIdx
    let lo = 0
    let hi = piles.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      const pileTop = piles[mid][piles[mid].length - 1]
      if (pileTop.value >= newIdx) {
        hi = mid
      } else {
        lo = mid + 1
      }
    }

    const card: PileCard = {
      value: newIdx,
      match,
      prev: lo > 0 ? piles[lo - 1][piles[lo - 1].length - 1] : null
    }

    if (lo === piles.length) {
      piles.push([card])
    } else {
      piles[lo].push(card)
    }
  }

  // Backtrack from rightmost pile to reconstruct LIS
  const lis: Array<[number, number]> = []
  let current: PileCard | null = piles[piles.length - 1][piles[piles.length - 1].length - 1]
  while (current) {
    lis.unshift(current.match)
    current = current.prev
  }

  return lis
}

/**
 * LCS-based diff for regions without unique anchors.
 */
function lcsDiff(
  oldLines: string[], oldStart: number, oldEnd: number,
  newLines: string[], newStart: number, newEnd: number,
  ops: DiffOp[],
  normalize: (line: string) => string
): void {
  const oldLen = oldEnd - oldStart
  const newLen = newEnd - newStart

  // Build LCS table
  const dp: number[][] = Array(oldLen + 1).fill(null).map(() =>
    Array(newLen + 1).fill(0)
  )

  for (let i = 1; i <= oldLen; i++) {
    for (let j = 1; j <= newLen; j++) {
      if (normalize(oldLines[oldStart + i - 1]) === normalize(newLines[newStart + j - 1])) {
        dp[i][j] = dp[i - 1][j - 1] + 1
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1])
      }
    }
  }

  // Backtrack to get diff operations
  let i = oldLen
  let j = newLen
  const tempOps: DiffOp[] = []

  while (i > 0 || j > 0) {
    const oldIdx = oldStart + i - 1
    const newIdx = newStart + j - 1

    if (i > 0 && j > 0 && normalize(oldLines[oldIdx]) === normalize(newLines[newIdx])) {
      tempOps.unshift({
        type: 'equal',
        oldStart: oldIdx,
        oldEnd: oldIdx + 1,
        newStart: newIdx,
        newEnd: newIdx + 1,
        lines: [oldLines[oldIdx]]
      })
      i--
      j--
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      tempOps.unshift({
        type: 'insert',
        oldStart: oldIdx + 1,
        oldEnd: oldIdx + 1,
        newStart: newIdx,
        newEnd: newIdx + 1,
        lines: [newLines[newIdx]]
      })
      j--
    } else if (i > 0) {
      tempOps.unshift({
        type: 'delete',
        oldStart: oldIdx,
        oldEnd: oldIdx + 1,
        newStart: newIdx + 1,
        newEnd: newIdx + 1,
        lines: [oldLines[oldIdx]]
      })
      i--
    }
  }

  // Merge consecutive operations of same type
  for (const op of tempOps) {
    const last = ops[ops.length - 1]
    if (last && last.type === op.type && last.oldEnd === op.oldStart && last.newEnd === op.newStart) {
      last.oldEnd = op.oldEnd
      last.newEnd = op.newEnd
      last.lines.push(...op.lines)
    } else {
      ops.push(op)
    }
  }
}

// ============================================================================
// Output Formatting
// ============================================================================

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
export function toUnifiedDiff(
  result: PatienceDiffResult,
  options: { contextLines?: number } = {}
): DiffHunk[] {
  const { contextLines = 3 } = options
  const { ops, oldLines, newLines } = result

  // Merge operations and generate lines with line numbers
  const allLines: Array<DiffLine & { origOldIdx?: number; origNewIdx?: number }> = []

  // Track current position
  const oldLineNo = 1
  const newLineNo = 1
  let lastOldEnd = 0
  let lastNewEnd = 0

  for (const op of ops) {
    // Fill in any gaps with context lines (equal lines not captured)
    while (lastOldEnd < op.oldStart && lastNewEnd < op.newStart) {
      allLines.push({
        type: 'context',
        content: oldLines[lastOldEnd],
        oldLineNo: lastOldEnd + 1,
        newLineNo: lastNewEnd + 1,
        origOldIdx: lastOldEnd,
        origNewIdx: lastNewEnd
      })
      lastOldEnd++
      lastNewEnd++
    }

    if (op.type === 'equal') {
      for (let i = 0; i < op.lines.length; i++) {
        allLines.push({
          type: 'context',
          content: op.lines[i],
          oldLineNo: op.oldStart + i + 1,
          newLineNo: op.newStart + i + 1,
          origOldIdx: op.oldStart + i,
          origNewIdx: op.newStart + i
        })
      }
      lastOldEnd = op.oldEnd
      lastNewEnd = op.newEnd
    } else if (op.type === 'delete') {
      for (let i = 0; i < op.lines.length; i++) {
        allLines.push({
          type: 'deletion',
          content: op.lines[i],
          oldLineNo: op.oldStart + i + 1,
          origOldIdx: op.oldStart + i
        })
      }
      lastOldEnd = op.oldEnd
    } else if (op.type === 'insert') {
      for (let i = 0; i < op.lines.length; i++) {
        allLines.push({
          type: 'addition',
          content: op.lines[i],
          newLineNo: op.newStart + i + 1,
          origNewIdx: op.newStart + i
        })
      }
      lastNewEnd = op.newEnd
    }
  }

  // Add remaining context if any
  while (lastOldEnd < oldLines.length && lastNewEnd < newLines.length) {
    allLines.push({
      type: 'context',
      content: oldLines[lastOldEnd],
      oldLineNo: lastOldEnd + 1,
      newLineNo: lastNewEnd + 1,
      origOldIdx: lastOldEnd,
      origNewIdx: lastNewEnd
    })
    lastOldEnd++
    lastNewEnd++
  }

  // Find change positions (non-context lines)
  const changePositions: number[] = []
  allLines.forEach((line, idx) => {
    if (line.type !== 'context') {
      changePositions.push(idx)
    }
  })

  if (changePositions.length === 0) {
    return [] // No changes
  }

  // Group changes into hunks with context
  const hunks: DiffHunk[] = []
  let hunkStartIdx = Math.max(0, changePositions[0] - contextLines)
  let hunkEndIdx = Math.min(allLines.length - 1, changePositions[0] + contextLines)

  for (let i = 1; i < changePositions.length; i++) {
    const nextStartIdx = Math.max(0, changePositions[i] - contextLines)
    const nextEndIdx = Math.min(allLines.length - 1, changePositions[i] + contextLines)

    if (nextStartIdx <= hunkEndIdx + 1) {
      // Merge hunks
      hunkEndIdx = nextEndIdx
    } else {
      // Create current hunk and start new one
      hunks.push(createHunkFromLines(allLines, hunkStartIdx, hunkEndIdx))
      hunkStartIdx = nextStartIdx
      hunkEndIdx = nextEndIdx
    }
  }

  // Add final hunk
  hunks.push(createHunkFromLines(allLines, hunkStartIdx, hunkEndIdx))

  return hunks
}

/**
 * Create a hunk from a range of lines.
 */
function createHunkFromLines(
  allLines: Array<DiffLine & { origOldIdx?: number; origNewIdx?: number }>,
  startIdx: number,
  endIdx: number
): DiffHunk {
  const lines: DiffLine[] = []
  let oldStart = 0
  let oldCount = 0
  let newStart = 0
  let newCount = 0
  let foundFirst = false

  for (let i = startIdx; i <= endIdx; i++) {
    const line = allLines[i]
    if (!line) continue

    if (!foundFirst) {
      oldStart = line.oldLineNo || 1
      newStart = line.newLineNo || 1
      foundFirst = true
    }

    lines.push({
      type: line.type,
      content: line.content,
      oldLineNo: line.oldLineNo,
      newLineNo: line.newLineNo
    })

    if (line.type === 'context') {
      oldCount++
      newCount++
    } else if (line.type === 'deletion') {
      oldCount++
    } else if (line.type === 'addition') {
      newCount++
    }
  }

  return {
    oldStart,
    oldCount,
    newStart,
    newCount,
    lines
  }
}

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
export function formatPatienceDiff(
  result: PatienceDiffResult,
  options: { contextLines?: number } = {}
): string {
  const hunks = toUnifiedDiff(result, options)
  const lines: string[] = []

  for (const hunk of hunks) {
    lines.push(`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`)

    for (const line of hunk.lines) {
      const prefix = line.type === 'addition' ? '+' : line.type === 'deletion' ? '-' : ' '
      lines.push(`${prefix}${line.content}`)
    }
  }

  return lines.join('\n')
}

// ============================================================================
// String-based API (convenience wrappers)
// ============================================================================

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
export function computePatienceUnifiedDiff(
  oldContent: string,
  newContent: string,
  options: PatienceDiffOptions & { context?: number } = {}
): DiffHunk[] {
  const oldLines = oldContent ? oldContent.split('\n') : []
  const newLines = newContent ? newContent.split('\n') : []

  // Handle edge cases
  if (oldLines.length === 0 || (oldLines.length === 1 && oldLines[0] === '')) {
    if (newLines.length === 0 || (newLines.length === 1 && newLines[0] === '')) {
      return []
    }
    return [{
      oldStart: 0,
      oldCount: 0,
      newStart: 1,
      newCount: newLines.length,
      lines: newLines.map((line, i) => ({
        type: 'addition' as const,
        content: line,
        newLineNo: i + 1
      }))
    }]
  }

  if (newLines.length === 0 || (newLines.length === 1 && newLines[0] === '')) {
    return [{
      oldStart: 1,
      oldCount: oldLines.length,
      newStart: 0,
      newCount: 0,
      lines: oldLines.map((line, i) => ({
        type: 'deletion' as const,
        content: line,
        oldLineNo: i + 1
      }))
    }]
  }

  const result = computePatienceDiff(oldLines, newLines, options)
  return toUnifiedDiff(result, { contextLines: options.context ?? 3 })
}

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
export function shouldUsePatienceDiff(
  oldContent: string,
  newContent: string
): boolean {
  const oldLines = oldContent.split('\n')
  const newLines = newContent.split('\n')

  // Count unique lines in both
  const oldCounts = new Map<string, number>()
  const newCounts = new Map<string, number>()

  for (const line of oldLines) {
    oldCounts.set(line, (oldCounts.get(line) || 0) + 1)
  }

  for (const line of newLines) {
    newCounts.set(line, (newCounts.get(line) || 0) + 1)
  }

  // Count unique matches
  let uniqueMatches = 0
  const oldCountEntries = Array.from(oldCounts.entries())
  for (const [line, count] of oldCountEntries) {
    if (count === 1 && newCounts.get(line) === 1) {
      uniqueMatches++
    }
  }

  // Patience diff is beneficial if there are meaningful unique anchors
  // Heuristic: at least 10% of lines or at least 3 unique matches
  const threshold = Math.max(3, Math.floor(Math.min(oldLines.length, newLines.length) * 0.1))
  return uniqueMatches >= threshold
}
