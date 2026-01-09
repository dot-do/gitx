/**
 * @fileoverview Patch Parsing and Application
 *
 * This module provides functionality for parsing and applying unified diff patches
 * to files. It supports standard unified diff format as well as Git-extended headers.
 *
 * ## Features
 *
 * - Parse unified diff format (.patch files)
 * - Apply patches to file content
 * - Support for --check, --reverse, and --index flags
 * - Handle patch conflicts and rejections
 * - Support git-formatted patches with metadata
 * - Fuzz factor for flexible patch application
 *
 * ## Usage Example
 *
 * ```typescript
 * import { parsePatch, applyPatch, reversePatch } from './core/patch'
 *
 * // Parse a patch file
 * const patches = parsePatch(patchContent)
 *
 * // Apply a patch
 * const result = applyPatch(fileContent, patches[0])
 * if (result.success) {
 *   console.log('Patched content:', result.content)
 * }
 *
 * // Apply in reverse
 * const reversed = reversePatch(patches[0])
 * const undone = applyPatch(modifiedContent, reversed)
 * ```
 *
 * @module core/patch
 */

// ============================================================================
// Types
// ============================================================================

/**
 * Line type in a patch hunk
 */
export type PatchLineType = 'context' | 'addition' | 'deletion'

/**
 * A single line in a patch hunk.
 *
 * @property type - Line type: context, addition, or deletion
 * @property content - The line content (without prefix)
 * @property noNewline - Whether this line has "No newline at end of file" marker
 */
export interface PatchLine {
  /** Line type */
  type: PatchLineType
  /** Line content (without +/-/space prefix) */
  content: string
  /** No newline at end of file marker */
  noNewline?: boolean
}

/**
 * A hunk in a patch representing a contiguous block of changes.
 *
 * @property oldStart - Starting line number in old file (1-indexed)
 * @property oldCount - Number of lines from old file
 * @property newStart - Starting line number in new file (1-indexed)
 * @property newCount - Number of lines in new file
 * @property header - Optional hunk header (e.g., function name)
 * @property lines - Array of patch lines in this hunk
 */
export interface PatchHunk {
  /** Old file start line (1-indexed) */
  oldStart: number
  /** Old file line count */
  oldCount: number
  /** New file start line (1-indexed) */
  newStart: number
  /** New file line count */
  newCount: number
  /** Hunk header (e.g., function name) */
  header?: string
  /** Lines in this hunk */
  lines: PatchLine[]
}

/**
 * A complete patch for a single file.
 *
 * @property oldPath - Original file path (null for new files)
 * @property newPath - New file path (null for deleted files)
 * @property oldMode - Original file mode (e.g., '100644')
 * @property newMode - New file mode
 * @property isNewFile - Whether this creates a new file
 * @property isDeletedFile - Whether this deletes a file
 * @property isBinary - Whether this is a binary file patch
 * @property hunks - Array of patch hunks
 */
export interface Patch {
  /** Original file path (null for new files) */
  oldPath: string | null
  /** New file path (null for deleted files) */
  newPath: string | null
  /** Original file mode */
  oldMode?: string
  /** New file mode */
  newMode?: string
  /** Is this a new file? */
  isNewFile?: boolean
  /** Is this a deleted file? */
  isDeletedFile?: boolean
  /** Is this a binary file? */
  isBinary?: boolean
  /** Similarity index for renames */
  similarity?: number
  /** Old index SHA */
  oldIndex?: string
  /** New index SHA */
  newIndex?: string
  /** Hunks in this patch */
  hunks: PatchHunk[]
}

/**
 * Options for applying a patch.
 *
 * @property checkOnly - Only check if patch would apply (--check)
 * @property fuzz - Fuzz factor for context matching (default: 0)
 * @property reverse - Apply patch in reverse
 */
export interface PatchOptions {
  /** Only check if patch would apply (--check) */
  checkOnly?: boolean
  /** Fuzz factor for context matching */
  fuzz?: number
  /** Apply patch in reverse */
  reverse?: boolean
}

/**
 * Result of applying a patch.
 *
 * @property success - Whether the patch was applied successfully
 * @property content - The resulting content (unchanged if checkOnly or failed)
 * @property error - Error message if patch failed
 * @property isDeleted - Whether the file was deleted
 * @property offset - Line offset adjustment used
 */
export interface PatchResult {
  /** Whether the patch was applied successfully */
  success: boolean
  /** The resulting content */
  content?: string
  /** Error message if patch failed */
  error?: string
  /** Whether the file was deleted */
  isDeleted?: boolean
  /** Line offset adjustment used */
  offset?: number
}

/**
 * Result of applying a single hunk.
 *
 * @property success - Whether the hunk was applied successfully
 * @property lines - The resulting lines
 * @property offset - The line offset adjustment
 */
export interface HunkResult {
  /** Whether the hunk was applied successfully */
  success: boolean
  /** The resulting lines */
  lines?: string[]
  /** The line offset adjustment */
  offset?: number
  /** Error message if hunk failed */
  error?: string
}

// ============================================================================
// Patch Parsing
// ============================================================================

/**
 * Parse a patch file containing one or more patches.
 *
 * @description Parses unified diff format patches, including Git-extended headers.
 * Handles multiple files in a single patch file, new file creation, file deletion,
 * mode changes, and rename detection.
 *
 * @param patchText - The patch file content as a string
 * @returns Array of Patch objects for each file in the patch
 *
 * @example
 * const patchText = fs.readFileSync('changes.patch', 'utf-8')
 * const patches = parsePatch(patchText)
 * for (const patch of patches) {
 *   console.log(`Patch for: ${patch.newPath || patch.oldPath}`)
 * }
 */
export function parsePatch(patchText: string): Patch[] {
  const patches: Patch[] = []

  if (!patchText || !patchText.trim()) {
    return patches
  }

  // Normalize line endings
  const normalizedText = patchText.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = normalizedText.split('\n')

  let currentPatch: Partial<Patch> | null = null
  let currentHunk: PatchHunk | null = null
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    // Check for diff --git header (start of new patch)
    if (line.startsWith('diff --git ')) {
      // Save current hunk if exists
      if (currentHunk && currentPatch) {
        currentPatch.hunks!.push(currentHunk)
        currentHunk = null
      }

      // Save previous patch
      if (currentPatch && (currentPatch.hunks?.length || currentPatch.isBinary)) {
        patches.push(currentPatch as Patch)
      }

      currentPatch = { hunks: [] }
      currentHunk = null

      // Parse git diff header: diff --git a/path b/path
      const match = line.match(/^diff --git a\/(.+) b\/(.+)$/)
      if (match) {
        currentPatch.oldPath = match[1]
        currentPatch.newPath = match[2]
      }

      i++
      continue
    }

    // Check for --- header (start of new patch or continuation)
    if (line.startsWith('--- ')) {
      // If we have a current patch with hunks OR an unsaved hunk, this starts a new patch
      const hasContent = currentPatch && (
        (currentPatch.hunks && currentPatch.hunks.length > 0) ||
        currentHunk !== null
      )

      if (hasContent) {
        // Save current hunk if exists
        if (currentHunk) {
          currentPatch!.hunks!.push(currentHunk)
          currentHunk = null
        }
        // Save current patch
        patches.push(currentPatch as Patch)
        currentPatch = { hunks: [] }
      }

      // Start new patch if we don't have one
      if (!currentPatch) {
        currentPatch = { hunks: [] }
      }

      const pathMatch = line.match(/^--- (?:a\/)?(.+)$/)
      if (pathMatch) {
        if (pathMatch[1] === '/dev/null') {
          currentPatch.oldPath = null
          currentPatch.isNewFile = true
        } else {
          currentPatch.oldPath = pathMatch[1]
        }
      }

      i++
      continue
    }

    // Check for +++ header
    if (line.startsWith('+++ ')) {
      if (!currentPatch) {
        currentPatch = { hunks: [] }
      }

      const pathMatch = line.match(/^\+\+\+ (?:b\/)?(.+)$/)
      if (pathMatch) {
        if (pathMatch[1] === '/dev/null') {
          currentPatch.newPath = null
          currentPatch.isDeletedFile = true
        } else {
          currentPatch.newPath = pathMatch[1]
        }
      }

      i++
      continue
    }

    // Check for extended git headers
    if (currentPatch) {
      if (line.startsWith('old mode ')) {
        currentPatch.oldMode = line.substring(9).trim()
        i++
        continue
      }

      if (line.startsWith('new mode ')) {
        currentPatch.newMode = line.substring(9).trim()
        i++
        continue
      }

      if (line.startsWith('similarity index ')) {
        const match = line.match(/similarity index (\d+)%/)
        if (match) {
          currentPatch.similarity = parseInt(match[1], 10)
        }
        i++
        continue
      }

      if (line.startsWith('index ')) {
        const match = line.match(/^index ([a-f0-9]+)\.\.([a-f0-9]+)/)
        if (match) {
          currentPatch.oldIndex = match[1]
          currentPatch.newIndex = match[2]
        }
        i++
        continue
      }

      if (line.startsWith('rename from ') || line.startsWith('rename to ') ||
          line.startsWith('copy from ') || line.startsWith('copy to ') ||
          line.startsWith('new file mode ') || line.startsWith('deleted file mode ')) {
        i++
        continue
      }

      // Check for binary file
      if (line.startsWith('Binary files ') || line.includes('Binary files ')) {
        currentPatch.isBinary = true
        i++
        continue
      }
    }

    // Check for hunk header
    const hunkMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))?(?: @@(.*))?$/)
    if (hunkMatch) {
      if (!currentPatch) {
        currentPatch = { hunks: [] }
      }

      // Save previous hunk
      if (currentHunk) {
        currentPatch.hunks!.push(currentHunk)
      }

      currentHunk = {
        oldStart: parseInt(hunkMatch[1], 10),
        oldCount: hunkMatch[2] !== undefined ? parseInt(hunkMatch[2], 10) : 1,
        newStart: parseInt(hunkMatch[3], 10),
        newCount: hunkMatch[4] !== undefined ? parseInt(hunkMatch[4], 10) : 1,
        header: hunkMatch[5]?.trim() || undefined,
        lines: []
      }

      i++
      continue
    }

    // Check for hunk lines
    if (currentHunk) {
      if (line.startsWith(' ')) {
        currentHunk.lines.push({
          type: 'context',
          content: line.substring(1)
        })
        i++
        continue
      }

      if (line.startsWith('-')) {
        currentHunk.lines.push({
          type: 'deletion',
          content: line.substring(1)
        })
        i++
        continue
      }

      if (line.startsWith('+')) {
        currentHunk.lines.push({
          type: 'addition',
          content: line.substring(1)
        })
        i++
        continue
      }

      // Check for "No newline at end of file" marker
      if (line.startsWith('\\ No newline at end of file') || line === '\\ No newline at end of file') {
        // Mark the previous line as having no newline
        if (currentHunk.lines.length > 0) {
          currentHunk.lines[currentHunk.lines.length - 1].noNewline = true
        }
        i++
        continue
      }
    }

    // Empty lines or unrecognized content
    i++
  }

  // Save final hunk and patch
  if (currentHunk && currentPatch) {
    currentPatch.hunks!.push(currentHunk)
  }

  if (currentPatch && (currentPatch.hunks?.length || currentPatch.isBinary)) {
    patches.push(currentPatch as Patch)
  }

  return patches
}

/**
 * Parse a unified diff format string into hunks.
 *
 * @description Parses just the hunk portion of a unified diff (without file headers).
 * Useful for parsing diffs that are already associated with a specific file.
 *
 * @param diff - The unified diff string (hunks only)
 * @returns Array of PatchHunk objects
 *
 * @example
 * const diff = `@@ -1,3 +1,3 @@
 *  context
 * -old line
 * +new line
 *  context`
 * const hunks = parseUnifiedDiff(diff)
 */
export function parseUnifiedDiff(diff: string): PatchHunk[] {
  const hunks: PatchHunk[] = []
  const lines = diff.split('\n')
  let currentHunk: PatchHunk | null = null

  for (const line of lines) {
    const hunkMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))?(?: @@(.*))?$/)

    if (hunkMatch) {
      if (currentHunk) {
        hunks.push(currentHunk)
      }

      currentHunk = {
        oldStart: parseInt(hunkMatch[1], 10),
        oldCount: hunkMatch[2] !== undefined ? parseInt(hunkMatch[2], 10) : 1,
        newStart: parseInt(hunkMatch[3], 10),
        newCount: hunkMatch[4] !== undefined ? parseInt(hunkMatch[4], 10) : 1,
        header: hunkMatch[5]?.trim() || undefined,
        lines: []
      }
      continue
    }

    if (currentHunk) {
      if (line.startsWith(' ')) {
        currentHunk.lines.push({
          type: 'context',
          content: line.substring(1)
        })
      } else if (line.startsWith('-')) {
        currentHunk.lines.push({
          type: 'deletion',
          content: line.substring(1)
        })
      } else if (line.startsWith('+')) {
        currentHunk.lines.push({
          type: 'addition',
          content: line.substring(1)
        })
      } else if (line.startsWith('\\ No newline')) {
        if (currentHunk.lines.length > 0) {
          currentHunk.lines[currentHunk.lines.length - 1].noNewline = true
        }
      }
    }
  }

  if (currentHunk) {
    hunks.push(currentHunk)
  }

  return hunks
}

// ============================================================================
// Patch Application
// ============================================================================

/**
 * Apply a patch to file content.
 *
 * @description Applies a parsed patch to the given file content. Supports
 * check-only mode, fuzz factor for flexible matching, and handles special
 * cases like new file creation and file deletion.
 *
 * @param content - The original file content
 * @param patch - The patch to apply
 * @param options - Options for patch application
 * @returns PatchResult with success status and resulting content
 *
 * @example
 * const result = applyPatch(fileContent, patch)
 * if (result.success) {
 *   fs.writeFileSync(filePath, result.content)
 * } else {
 *   console.error('Patch failed:', result.error)
 * }
 *
 * @example
 * // Check mode - don't actually apply
 * const result = applyPatch(content, patch, { checkOnly: true })
 * if (result.success) {
 *   console.log('Patch would apply cleanly')
 * }
 */
export function applyPatch(
  content: string,
  patch: Patch,
  options: PatchOptions = {}
): PatchResult {
  const { checkOnly = false, fuzz = 0 } = options

  // Handle new file creation
  if (patch.isNewFile) {
    const newLines: string[] = []
    for (const hunk of patch.hunks) {
      for (const line of hunk.lines) {
        if (line.type === 'addition') {
          newLines.push(line.content)
        }
      }
    }

    const newContent = newLines.join('\n')

    if (checkOnly) {
      return { success: true, content }
    }

    return { success: true, content: newContent }
  }

  // Handle file deletion
  if (patch.isDeletedFile) {
    // Verify content matches what we're deleting
    const lines = splitLines(content)
    let allMatch = true

    for (const hunk of patch.hunks) {
      for (const line of hunk.lines) {
        if (line.type === 'deletion') {
          // Just verify deletions exist somewhere in the file
          if (!lines.includes(line.content)) {
            allMatch = false
            break
          }
        }
      }
      if (!allMatch) break
    }

    if (!allMatch && fuzz === 0) {
      return {
        success: false,
        error: 'File content does not match deletion patch',
        content
      }
    }

    if (checkOnly) {
      return { success: true, content }
    }

    return { success: true, content: '', isDeleted: true }
  }

  // Apply regular patch with hunks
  let lines = splitLines(content)
  let totalOffset = 0

  for (const hunk of patch.hunks) {
    const result = applyHunk(lines, hunk, totalOffset, fuzz)

    if (!result.success) {
      return {
        success: false,
        error: result.error || `Failed to apply hunk at line ${hunk.oldStart}`,
        content
      }
    }

    lines = result.lines!
    totalOffset += result.offset || 0
  }

  if (checkOnly) {
    return { success: true, content }
  }

  // Reconstruct content, preserving trailing newline if present
  let resultContent = lines.join('\n')
  if (content.endsWith('\n') && !resultContent.endsWith('\n')) {
    resultContent += '\n'
  }

  return { success: true, content: resultContent }
}

/**
 * Apply a single hunk to an array of lines.
 *
 * @description Applies a single patch hunk to the given lines array.
 * Uses context lines to find the correct position and applies
 * deletions and additions.
 *
 * @param lines - Array of file lines
 * @param hunk - The hunk to apply
 * @param offset - Current line offset from previous hunks
 * @param fuzz - Fuzz factor for flexible matching (default: 0)
 * @returns HunkResult with success status and resulting lines
 *
 * @example
 * const lines = ['line1', 'line2', 'line3']
 * const result = applyHunk(lines, hunk, 0)
 * if (result.success) {
 *   console.log('New lines:', result.lines)
 * }
 */
export function applyHunk(
  lines: string[],
  hunk: PatchHunk,
  offset: number = 0,
  fuzz: number = 0
): HunkResult {
  // Find the start position for this hunk
  // Account for offset from previous hunks
  const targetStart = hunk.oldStart - 1 + offset

  // Try to find the exact match first, then with fuzz
  let startPos = findHunkPosition(lines, hunk, targetStart, fuzz)

  if (startPos === -1) {
    return {
      success: false,
      error: `Could not find matching context for hunk at line ${hunk.oldStart}`
    }
  }

  // Build the new lines array
  const result = [...lines]
  let pos = startPos
  let addedLines = 0
  let removedLines = 0

  // Process hunk lines
  for (const patchLine of hunk.lines) {
    switch (patchLine.type) {
      case 'context':
        // Verify context matches (with trimmed comparison for flexibility)
        if (pos < result.length) {
          if (result[pos].trim() !== patchLine.content.trim() &&
              result[pos] !== patchLine.content) {
            // Context mismatch, but allow with fuzz
            if (fuzz === 0) {
              return {
                success: false,
                error: `Context mismatch at line ${pos + 1}: expected "${patchLine.content}", got "${result[pos]}"`
              }
            }
          }
          pos++
        }
        break

      case 'deletion':
        // Verify the line to be deleted matches
        if (pos < result.length) {
          if (result[pos].trim() !== patchLine.content.trim() &&
              result[pos] !== patchLine.content) {
            // Allow fuzz factor for minor mismatches
            if (fuzz === 0) {
              return {
                success: false,
                error: `Deletion mismatch at line ${pos + 1}: expected "${patchLine.content}", got "${result[pos]}"`
              }
            }
          }
          result.splice(pos, 1)
          removedLines++
        }
        break

      case 'addition':
        result.splice(pos, 0, patchLine.content)
        pos++
        addedLines++
        break
    }
  }

  return {
    success: true,
    lines: result,
    offset: addedLines - removedLines
  }
}

/**
 * Find the position in lines where a hunk should be applied.
 *
 * @param lines - Array of file lines
 * @param hunk - The hunk to find position for
 * @param targetStart - Expected start position
 * @param fuzz - Fuzz factor for searching
 * @returns Index where hunk should be applied, or -1 if not found
 */
function findHunkPosition(
  lines: string[],
  hunk: PatchHunk,
  targetStart: number,
  fuzz: number
): number {
  // Get the context and deletion lines from the hunk for matching
  const matchLines: string[] = []
  for (const line of hunk.lines) {
    if (line.type === 'context' || line.type === 'deletion') {
      matchLines.push(line.content)
    }
  }

  if (matchLines.length === 0) {
    // No context or deletion lines - just use target position
    return Math.min(targetStart, lines.length)
  }

  // Try exact position first
  if (matchAtPosition(lines, matchLines, targetStart)) {
    return targetStart
  }

  // Try positions around target with fuzz
  for (let i = 1; i <= fuzz; i++) {
    // Try after target
    if (targetStart + i < lines.length && matchAtPosition(lines, matchLines, targetStart + i)) {
      return targetStart + i
    }
    // Try before target
    if (targetStart - i >= 0 && matchAtPosition(lines, matchLines, targetStart - i)) {
      return targetStart - i
    }
  }

  // Also try scanning the entire file for matching context
  if (fuzz > 0) {
    for (let i = 0; i <= lines.length - matchLines.length; i++) {
      if (i === targetStart) continue // Already tried
      if (matchAtPosition(lines, matchLines, i)) {
        return i
      }
    }
  }

  return -1
}

/**
 * Check if match lines exist at a given position.
 */
function matchAtPosition(
  lines: string[],
  matchLines: string[],
  pos: number
): boolean {
  if (pos < 0 || pos + matchLines.length > lines.length) {
    return false
  }

  for (let i = 0; i < matchLines.length; i++) {
    const fileLine = lines[pos + i]
    const matchLine = matchLines[i]

    // Try exact match first, then trimmed match
    if (fileLine !== matchLine && fileLine.trim() !== matchLine.trim()) {
      return false
    }
  }

  return true
}

// ============================================================================
// Reverse Patch
// ============================================================================

/**
 * Reverse a patch (swap additions and deletions).
 *
 * @description Creates a new patch that will undo the changes of the original.
 * Additions become deletions and vice versa. Useful for implementing
 * the --reverse flag.
 *
 * @param patch - The patch to reverse
 * @returns A new reversed Patch object
 *
 * @example
 * const forwardPatch = parsePatch(patchContent)[0]
 * const reversePatch = reversePatch(forwardPatch)
 *
 * // Apply forward patch
 * const modified = applyPatch(original, forwardPatch)
 *
 * // Apply reverse to get original back
 * const restored = applyPatch(modified.content, reversePatch)
 */
export function reversePatch(patch: Patch): Patch {
  const reversedHunks: PatchHunk[] = patch.hunks.map(hunk => {
    // Reverse line types and reorder: additions become deletions first, then deletions become additions
    const reversedLines: PatchLine[] = []

    // Process lines in groups: context lines pass through,
    // but for deletion/addition pairs, we need to reverse the types and reorder
    let i = 0
    while (i < hunk.lines.length) {
      const line = hunk.lines[i]

      if (line.type === 'context') {
        reversedLines.push({ ...line })
        i++
      } else {
        // Collect consecutive deletion/addition lines
        const deletions: PatchLine[] = []
        const additions: PatchLine[] = []

        while (i < hunk.lines.length && hunk.lines[i].type !== 'context') {
          const l = hunk.lines[i]
          if (l.type === 'deletion') {
            deletions.push(l)
          } else if (l.type === 'addition') {
            additions.push(l)
          }
          i++
        }

        // Reversed: additions become deletions, deletions become additions
        // Output order: deletions (from original additions) first, then additions (from original deletions)
        for (const add of additions) {
          reversedLines.push({ ...add, type: 'deletion' as const })
        }
        for (const del of deletions) {
          reversedLines.push({ ...del, type: 'addition' as const })
        }
      }
    }

    return {
      // Swap old and new positions
      oldStart: hunk.newStart,
      oldCount: hunk.newCount,
      newStart: hunk.oldStart,
      newCount: hunk.oldCount,
      header: hunk.header,
      lines: reversedLines
    }
  })

  // Swap paths and file status
  const reversed: Patch = {
    oldPath: patch.newPath,
    newPath: patch.oldPath,
    oldMode: patch.newMode,
    newMode: patch.oldMode,
    hunks: reversedHunks
  }

  // Swap new file / deleted file status
  if (patch.isNewFile) {
    reversed.isDeletedFile = true
    reversed.isNewFile = undefined
  } else if (patch.isDeletedFile) {
    reversed.isNewFile = true
    reversed.isDeletedFile = undefined
  }

  return reversed
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Split content into lines, handling different line endings.
 */
function splitLines(content: string): string[] {
  if (!content) {
    return []
  }

  // Normalize line endings and split
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n')

  // Handle trailing newline
  if (normalized.endsWith('\n')) {
    const lines = normalized.slice(0, -1).split('\n')
    return lines
  }

  return normalized.split('\n')
}

/**
 * Format a patch back to unified diff format.
 *
 * @description Converts a Patch object back to unified diff text format.
 * Useful for displaying or saving patches.
 *
 * @param patch - The patch to format
 * @returns Unified diff format string
 *
 * @example
 * const patch = parsePatch(patchText)[0]
 * const formatted = formatPatch(patch)
 * console.log(formatted)
 */
export function formatPatch(patch: Patch): string {
  const lines: string[] = []

  // File headers
  const oldPath = patch.oldPath ? `a/${patch.oldPath}` : '/dev/null'
  const newPath = patch.newPath ? `b/${patch.newPath}` : '/dev/null'

  lines.push(`--- ${oldPath}`)
  lines.push(`+++ ${newPath}`)

  // Hunks
  for (const hunk of patch.hunks) {
    const header = hunk.header ? ` ${hunk.header}` : ''
    lines.push(`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@${header}`)

    for (const line of hunk.lines) {
      switch (line.type) {
        case 'context':
          lines.push(` ${line.content}`)
          break
        case 'addition':
          lines.push(`+${line.content}`)
          break
        case 'deletion':
          lines.push(`-${line.content}`)
          break
      }

      if (line.noNewline) {
        lines.push('\\ No newline at end of file')
      }
    }
  }

  return lines.join('\n')
}

/**
 * Create a patch from two content strings.
 *
 * @description Computes the diff between old and new content and creates
 * a Patch object. Uses simple line-based diff algorithm.
 *
 * @param oldContent - Original content
 * @param newContent - New content
 * @param oldPath - Path for old file
 * @param newPath - Path for new file
 * @returns A Patch object representing the changes
 *
 * @example
 * const patch = createPatch(oldContent, newContent, 'file.txt', 'file.txt')
 * const diff = formatPatch(patch)
 */
export function createPatch(
  oldContent: string,
  newContent: string,
  oldPath: string = 'file',
  newPath: string = 'file'
): Patch {
  const oldLines = splitLines(oldContent)
  const newLines = splitLines(newContent)

  // Simple diff algorithm - compute LCS
  const lcs = computeLCS(oldLines, newLines)
  const hunks = generateHunksFromLCS(oldLines, newLines, lcs)

  return {
    oldPath,
    newPath,
    hunks
  }
}

/**
 * Compute Longest Common Subsequence for diff generation.
 */
function computeLCS(oldLines: string[], newLines: string[]): number[][] {
  const m = oldLines.length
  const n = newLines.length
  const dp: number[][] = Array(m + 1).fill(null).map(() => Array(n + 1).fill(0))

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (oldLines[i - 1] === newLines[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1])
      }
    }
  }

  return dp
}

/**
 * Generate hunks from LCS computation.
 */
function generateHunksFromLCS(
  oldLines: string[],
  newLines: string[],
  dp: number[][]
): PatchHunk[] {
  const operations: Array<{ type: PatchLineType; content: string; oldIdx?: number; newIdx?: number }> = []

  let i = oldLines.length
  let j = newLines.length

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
      operations.unshift({
        type: 'context',
        content: oldLines[i - 1],
        oldIdx: i,
        newIdx: j
      })
      i--
      j--
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      operations.unshift({
        type: 'addition',
        content: newLines[j - 1],
        newIdx: j
      })
      j--
    } else if (i > 0) {
      operations.unshift({
        type: 'deletion',
        content: oldLines[i - 1],
        oldIdx: i
      })
      i--
    }
  }

  // Group operations into hunks with context
  const contextLines = 3
  const hunks: PatchHunk[] = []

  // Find change positions
  const changeIndices: number[] = []
  operations.forEach((op, idx) => {
    if (op.type !== 'context') {
      changeIndices.push(idx)
    }
  })

  if (changeIndices.length === 0) {
    return []
  }

  // Group into hunks
  let hunkStart = Math.max(0, changeIndices[0] - contextLines)
  let hunkEnd = Math.min(operations.length - 1, changeIndices[0] + contextLines)

  for (let k = 1; k < changeIndices.length; k++) {
    const nextStart = Math.max(0, changeIndices[k] - contextLines)
    const nextEnd = Math.min(operations.length - 1, changeIndices[k] + contextLines)

    if (nextStart <= hunkEnd + 1) {
      hunkEnd = nextEnd
    } else {
      hunks.push(createHunkFromOps(operations, hunkStart, hunkEnd))
      hunkStart = nextStart
      hunkEnd = nextEnd
    }
  }

  hunks.push(createHunkFromOps(operations, hunkStart, hunkEnd))

  return hunks
}

/**
 * Create a hunk from a range of operations.
 */
function createHunkFromOps(
  operations: Array<{ type: PatchLineType; content: string; oldIdx?: number; newIdx?: number }>,
  start: number,
  end: number
): PatchHunk {
  const lines: PatchLine[] = []
  let oldStart = 0
  let oldCount = 0
  let newStart = 0
  let newCount = 0
  let foundFirst = false

  for (let i = start; i <= end; i++) {
    const op = operations[i]
    if (!op) continue

    if (!foundFirst) {
      oldStart = op.oldIdx || 1
      newStart = op.newIdx || 1
      foundFirst = true
    }

    lines.push({
      type: op.type,
      content: op.content
    })

    if (op.type === 'context') {
      oldCount++
      newCount++
    } else if (op.type === 'deletion') {
      oldCount++
    } else if (op.type === 'addition') {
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
