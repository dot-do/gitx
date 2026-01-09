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
/**
 * Line type in a patch hunk
 */
export type PatchLineType = 'context' | 'addition' | 'deletion';
/**
 * A single line in a patch hunk.
 *
 * @property type - Line type: context, addition, or deletion
 * @property content - The line content (without prefix)
 * @property noNewline - Whether this line has "No newline at end of file" marker
 */
export interface PatchLine {
    /** Line type */
    type: PatchLineType;
    /** Line content (without +/-/space prefix) */
    content: string;
    /** No newline at end of file marker */
    noNewline?: boolean;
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
    oldStart: number;
    /** Old file line count */
    oldCount: number;
    /** New file start line (1-indexed) */
    newStart: number;
    /** New file line count */
    newCount: number;
    /** Hunk header (e.g., function name) */
    header?: string;
    /** Lines in this hunk */
    lines: PatchLine[];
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
    oldPath: string | null;
    /** New file path (null for deleted files) */
    newPath: string | null;
    /** Original file mode */
    oldMode?: string;
    /** New file mode */
    newMode?: string;
    /** Is this a new file? */
    isNewFile?: boolean;
    /** Is this a deleted file? */
    isDeletedFile?: boolean;
    /** Is this a binary file? */
    isBinary?: boolean;
    /** Similarity index for renames */
    similarity?: number;
    /** Old index SHA */
    oldIndex?: string;
    /** New index SHA */
    newIndex?: string;
    /** Hunks in this patch */
    hunks: PatchHunk[];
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
    checkOnly?: boolean;
    /** Fuzz factor for context matching */
    fuzz?: number;
    /** Apply patch in reverse */
    reverse?: boolean;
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
    success: boolean;
    /** The resulting content */
    content?: string;
    /** Error message if patch failed */
    error?: string;
    /** Whether the file was deleted */
    isDeleted?: boolean;
    /** Line offset adjustment used */
    offset?: number;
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
    success: boolean;
    /** The resulting lines */
    lines?: string[];
    /** The line offset adjustment */
    offset?: number;
    /** Error message if hunk failed */
    error?: string;
}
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
export declare function parsePatch(patchText: string): Patch[];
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
export declare function parseUnifiedDiff(diff: string): PatchHunk[];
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
export declare function applyPatch(content: string, patch: Patch, options?: PatchOptions): PatchResult;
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
export declare function applyHunk(lines: string[], hunk: PatchHunk, offset?: number, fuzz?: number): HunkResult;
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
export declare function reversePatch(patch: Patch): Patch;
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
export declare function formatPatch(patch: Patch): string;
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
export declare function createPatch(oldContent: string, newContent: string, oldPath?: string, newPath?: string): Patch;
//# sourceMappingURL=patch.d.ts.map