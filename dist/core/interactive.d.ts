/**
 * @fileoverview Interactive Staging Module
 *
 * This module implements git add -p style interactive hunk selection for staging.
 * It supports:
 * - Hunk-level staging with 'gitx add -p'
 * - Interactive UI for selecting hunks
 * - Split, edit, and manual hunk selection
 * - 'gitx reset -p' for unstaging hunks
 * - Binary file handling
 *
 * ## Usage Example
 *
 * ```typescript
 * import { InteractiveStager, stageHunksInteractively } from './core/interactive'
 *
 * // Create an interactive stager
 * const stager = new InteractiveStager(cwd, diff)
 *
 * // Get hunks for a file
 * const fileHunks = stager.getHunksForFile('src/index.ts')
 *
 * // Stage specific hunks
 * await stager.stageHunk(fileHunks[0])
 *
 * // Split a hunk into smaller pieces
 * const subHunks = stager.splitHunk(fileHunks[1])
 * ```
 *
 * @module core/interactive
 */
import type { Patch, PatchHunk } from './patch';
/**
 * User action for a hunk during interactive staging.
 */
export type HunkAction = 'y' | 'n' | 'q' | 'a' | 'd' | 's' | 'e' | '?' | 'k' | 'j' | 'g' | '/';
/**
 * Status of a hunk in the selection process.
 */
export type HunkStatus = 'undecided' | 'stage' | 'unstage' | 'skip';
/**
 * A hunk with additional metadata for interactive selection.
 */
export interface InteractiveHunk {
    /** Original hunk data */
    hunk: PatchHunk;
    /** File path this hunk belongs to */
    filePath: string;
    /** Index of this hunk in the file's hunk list */
    index: number;
    /** Current status in the selection process */
    status: HunkStatus;
    /** Whether this hunk can be split further */
    splittable: boolean;
    /** Parent hunk if this was split from another */
    parentIndex?: number;
}
/**
 * Options for interactive staging.
 */
export interface InteractiveOptions {
    /** Mode: 'add' for staging, 'reset' for unstaging */
    mode: 'add' | 'reset';
    /** Callback for user input */
    prompt?: (question: string) => Promise<string>;
    /** Callback for output */
    output?: (message: string) => void;
}
/**
 * Result of an interactive staging session.
 */
export interface InteractiveResult {
    /** Hunks that were selected for staging */
    staged: InteractiveHunk[];
    /** Hunks that were skipped */
    skipped: InteractiveHunk[];
    /** Whether the session was completed or aborted */
    completed: boolean;
    /** Number of files processed */
    filesProcessed: number;
}
/**
 * File change information for interactive staging.
 */
export interface FileChange {
    /** File path */
    path: string;
    /** Patch for this file */
    patch: Patch;
    /** All hunks for this file */
    hunks: InteractiveHunk[];
    /** Whether this is a binary file */
    isBinary: boolean;
    /** Whether this is a new file */
    isNewFile: boolean;
    /** Whether this file was deleted */
    isDeleted: boolean;
}
/**
 * Interactive staging controller for hunk-level staging operations.
 *
 * @description Provides an interface for interactively selecting which hunks
 * to stage or unstage. Supports splitting hunks, editing hunks, and
 * navigating through changes.
 *
 * @example
 * const stager = new InteractiveStager(cwd, diffOutput)
 * const result = await stager.run({
 *   mode: 'add',
 *   prompt: async (q) => readline.question(q),
 *   output: console.log
 * })
 */
export declare class InteractiveStager {
    private cwd;
    private files;
    private currentFileIndex;
    private currentHunkIndex;
    /**
     * Create a new InteractiveStager.
     *
     * @param cwd - Working directory (repository root)
     * @param diffOutput - Raw diff output to parse into hunks
     */
    constructor(cwd: string, diffOutput: string);
    /**
     * Parse diff output into file changes and hunks.
     */
    private parseChanges;
    /**
     * Check if a hunk can be split into smaller hunks.
     *
     * @description A hunk is splittable if it contains non-adjacent changes
     * separated by context lines.
     *
     * @param hunk - The hunk to check
     * @returns true if the hunk can be split
     */
    private isHunkSplittable;
    /**
     * Get all file changes.
     */
    getFiles(): FileChange[];
    /**
     * Get hunks for a specific file.
     *
     * @param filePath - Path to the file
     * @returns Array of interactive hunks for the file
     */
    getHunksForFile(filePath: string): InteractiveHunk[];
    /**
     * Get the current hunk being processed.
     */
    getCurrentHunk(): InteractiveHunk | null;
    /**
     * Get the current file being processed.
     */
    getCurrentFile(): FileChange | null;
    /**
     * Move to the next hunk.
     *
     * @returns true if there is a next hunk, false if at end
     */
    nextHunk(): boolean;
    /**
     * Move to the previous hunk.
     *
     * @returns true if there is a previous hunk, false if at start
     */
    previousHunk(): boolean;
    /**
     * Move to a specific hunk by index.
     *
     * @param fileIndex - File index
     * @param hunkIndex - Hunk index within the file
     * @returns true if the position is valid
     */
    goToHunk(fileIndex: number, hunkIndex: number): boolean;
    /**
     * Find the next undecided hunk.
     *
     * @returns true if an undecided hunk was found
     */
    findNextUndecided(): boolean;
    /**
     * Find the previous undecided hunk.
     *
     * @returns true if an undecided hunk was found
     */
    findPreviousUndecided(): boolean;
    /**
     * Set the status of the current hunk.
     *
     * @param status - New status for the hunk
     */
    setCurrentHunkStatus(status: HunkStatus): void;
    /**
     * Stage all remaining hunks in the current file.
     */
    stageRemainingInFile(): void;
    /**
     * Skip all remaining hunks in the current file.
     */
    skipRemainingInFile(): void;
    /**
     * Split the current hunk into smaller hunks.
     *
     * @returns Array of new hunks, or null if the hunk cannot be split
     */
    splitCurrentHunk(): InteractiveHunk[] | null;
    /**
     * Get a formatted display of the current hunk.
     *
     * @returns Formatted string showing the hunk with colors/markers
     */
    formatCurrentHunk(): string;
    /**
     * Get the progress string showing position in the staging process.
     *
     * @returns Progress string like "(1/3) Stage this hunk?"
     */
    getProgressString(): string;
    /**
     * Get all hunks marked for staging.
     *
     * @returns Array of hunks to be staged
     */
    getStagedHunks(): InteractiveHunk[];
    /**
     * Get all hunks marked as skipped.
     *
     * @returns Array of skipped hunks
     */
    getSkippedHunks(): InteractiveHunk[];
    /**
     * Check if there are any remaining undecided hunks.
     *
     * @returns true if there are undecided hunks
     */
    hasUndecidedHunks(): boolean;
    /**
     * Generate patch content for staged hunks only.
     *
     * @returns Patch string containing only staged hunks
     */
    generateStagedPatch(): string;
    /**
     * Run the interactive staging session.
     *
     * @param options - Interactive options including prompt callback
     * @returns Result of the interactive session
     */
    run(options: InteractiveOptions): Promise<InteractiveResult>;
    /**
     * Build the final result object.
     */
    private buildResult;
}
/**
 * Split a hunk into smaller hunks.
 *
 * @description Splits a hunk at context line boundaries. Each resulting
 * hunk will contain one contiguous block of changes with surrounding context.
 *
 * @param hunk - The hunk to split
 * @param contextLines - Number of context lines to preserve (default: 3)
 * @returns Array of smaller hunks
 *
 * @example
 * const hunks = splitHunk(largeHunk)
 * // Returns multiple smaller hunks
 */
export declare function splitHunk(hunk: PatchHunk, contextLines?: number): PatchHunk[];
/**
 * Edit a hunk manually by modifying the patch text.
 *
 * @description Allows manual editing of a hunk's patch text.
 * The edited text is parsed and validated before returning.
 *
 * @param hunk - The hunk to edit
 * @param editedText - The edited patch text
 * @returns The edited hunk, or null if the edit was invalid
 *
 * @example
 * const edited = editHunk(originalHunk, newPatchText)
 * if (edited) {
 *   // Use the edited hunk
 * }
 */
export declare function editHunk(hunk: PatchHunk, editedText: string): PatchHunk | null;
/**
 * Format a hunk for display with visual indicators.
 *
 * @description Formats a hunk with prefixes for easy reading.
 * Additions are prefixed with '+', deletions with '-', and
 * context lines with ' '.
 *
 * @param hunk - The hunk to format
 * @returns Formatted string for display
 */
export declare function formatHunkForDisplay(hunk: PatchHunk): string;
/**
 * Get help text for interactive staging commands.
 *
 * @returns Help text string
 */
export declare function getHelpText(): string;
/**
 * Stage hunks interactively.
 *
 * @description High-level function for interactive staging.
 * Creates an InteractiveStager and runs the session.
 *
 * @param cwd - Working directory
 * @param diffOutput - Diff output to process
 * @param options - Interactive options
 * @returns Result of the interactive session
 *
 * @example
 * const result = await stageHunksInteractively(cwd, diff, {
 *   mode: 'add',
 *   prompt: readline.question,
 *   output: console.log
 * })
 */
export declare function stageHunksInteractively(cwd: string, diffOutput: string, options: InteractiveOptions): Promise<InteractiveResult>;
/**
 * Create a patch containing only selected hunks.
 *
 * @description Filters hunks from a full diff to create a partial patch.
 *
 * @param fullPatch - Full patch string
 * @param selectedHunks - Indices of hunks to include
 * @returns Filtered patch string
 */
export declare function createPartialPatch(fullPatch: string, selectedHunks: Map<string, number[]>): string;
/**
 * Check if a file is binary based on its content.
 *
 * @description Checks for null bytes or other binary indicators.
 *
 * @param content - File content to check
 * @returns true if the file appears to be binary
 */
export declare function isBinaryContent(content: Buffer | string): boolean;
//# sourceMappingURL=interactive.d.ts.map