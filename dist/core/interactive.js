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
import { parsePatch, formatPatch } from './patch';
// ============================================================================
// InteractiveStager Class
// ============================================================================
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
export class InteractiveStager {
    cwd;
    files = [];
    currentFileIndex = 0;
    currentHunkIndex = 0;
    /**
     * Create a new InteractiveStager.
     *
     * @param cwd - Working directory (repository root)
     * @param diffOutput - Raw diff output to parse into hunks
     */
    constructor(cwd, diffOutput) {
        this.cwd = cwd;
        this.parseChanges(diffOutput);
    }
    /**
     * Parse diff output into file changes and hunks.
     */
    parseChanges(diffOutput) {
        const patches = parsePatch(diffOutput);
        for (const patch of patches) {
            const filePath = patch.newPath || patch.oldPath || 'unknown';
            const hunks = patch.hunks.map((hunk, index) => ({
                hunk,
                filePath,
                index,
                status: 'undecided',
                splittable: this.isHunkSplittable(hunk)
            }));
            this.files.push({
                path: filePath,
                patch,
                hunks,
                isBinary: patch.isBinary || false,
                isNewFile: patch.isNewFile || false,
                isDeleted: patch.isDeletedFile || false
            });
        }
    }
    /**
     * Check if a hunk can be split into smaller hunks.
     *
     * @description A hunk is splittable if it contains non-adjacent changes
     * separated by context lines.
     *
     * @param hunk - The hunk to check
     * @returns true if the hunk can be split
     */
    isHunkSplittable(hunk) {
        // A hunk is splittable if there are context lines between changes
        let foundChange = false;
        let foundContext = false;
        let foundSecondChange = false;
        for (const line of hunk.lines) {
            if (line.type === 'addition' || line.type === 'deletion') {
                if (foundContext && foundChange) {
                    foundSecondChange = true;
                    break;
                }
                foundChange = true;
            }
            else if (line.type === 'context') {
                if (foundChange) {
                    foundContext = true;
                }
            }
        }
        return foundSecondChange;
    }
    /**
     * Get all file changes.
     */
    getFiles() {
        return this.files;
    }
    /**
     * Get hunks for a specific file.
     *
     * @param filePath - Path to the file
     * @returns Array of interactive hunks for the file
     */
    getHunksForFile(filePath) {
        const file = this.files.find(f => f.path === filePath);
        return file?.hunks || [];
    }
    /**
     * Get the current hunk being processed.
     */
    getCurrentHunk() {
        const file = this.files[this.currentFileIndex];
        if (!file)
            return null;
        return file.hunks[this.currentHunkIndex] || null;
    }
    /**
     * Get the current file being processed.
     */
    getCurrentFile() {
        return this.files[this.currentFileIndex] || null;
    }
    /**
     * Move to the next hunk.
     *
     * @returns true if there is a next hunk, false if at end
     */
    nextHunk() {
        const file = this.files[this.currentFileIndex];
        if (!file)
            return false;
        this.currentHunkIndex++;
        if (this.currentHunkIndex >= file.hunks.length) {
            // Move to next file
            this.currentFileIndex++;
            this.currentHunkIndex = 0;
            if (this.currentFileIndex >= this.files.length) {
                return false;
            }
        }
        return true;
    }
    /**
     * Move to the previous hunk.
     *
     * @returns true if there is a previous hunk, false if at start
     */
    previousHunk() {
        if (this.currentHunkIndex > 0) {
            this.currentHunkIndex--;
            return true;
        }
        if (this.currentFileIndex > 0) {
            this.currentFileIndex--;
            const prevFile = this.files[this.currentFileIndex];
            this.currentHunkIndex = prevFile.hunks.length - 1;
            return true;
        }
        return false;
    }
    /**
     * Move to a specific hunk by index.
     *
     * @param fileIndex - File index
     * @param hunkIndex - Hunk index within the file
     * @returns true if the position is valid
     */
    goToHunk(fileIndex, hunkIndex) {
        if (fileIndex < 0 || fileIndex >= this.files.length) {
            return false;
        }
        const file = this.files[fileIndex];
        if (hunkIndex < 0 || hunkIndex >= file.hunks.length) {
            return false;
        }
        this.currentFileIndex = fileIndex;
        this.currentHunkIndex = hunkIndex;
        return true;
    }
    /**
     * Find the next undecided hunk.
     *
     * @returns true if an undecided hunk was found
     */
    findNextUndecided() {
        const startFile = this.currentFileIndex;
        const startHunk = this.currentHunkIndex;
        // Search from current position to end
        for (let f = this.currentFileIndex; f < this.files.length; f++) {
            const file = this.files[f];
            const startH = f === startFile ? startHunk + 1 : 0;
            for (let h = startH; h < file.hunks.length; h++) {
                if (file.hunks[h].status === 'undecided') {
                    this.currentFileIndex = f;
                    this.currentHunkIndex = h;
                    return true;
                }
            }
        }
        // Wrap around to beginning
        for (let f = 0; f <= startFile; f++) {
            const file = this.files[f];
            const endH = f === startFile ? startHunk : file.hunks.length;
            for (let h = 0; h < endH; h++) {
                if (file.hunks[h].status === 'undecided') {
                    this.currentFileIndex = f;
                    this.currentHunkIndex = h;
                    return true;
                }
            }
        }
        return false;
    }
    /**
     * Find the previous undecided hunk.
     *
     * @returns true if an undecided hunk was found
     */
    findPreviousUndecided() {
        const startFile = this.currentFileIndex;
        const startHunk = this.currentHunkIndex;
        // Search from current position to beginning
        for (let f = this.currentFileIndex; f >= 0; f--) {
            const file = this.files[f];
            const startH = f === startFile ? startHunk - 1 : file.hunks.length - 1;
            for (let h = startH; h >= 0; h--) {
                if (file.hunks[h].status === 'undecided') {
                    this.currentFileIndex = f;
                    this.currentHunkIndex = h;
                    return true;
                }
            }
        }
        return false;
    }
    /**
     * Set the status of the current hunk.
     *
     * @param status - New status for the hunk
     */
    setCurrentHunkStatus(status) {
        const hunk = this.getCurrentHunk();
        if (hunk) {
            hunk.status = status;
        }
    }
    /**
     * Stage all remaining hunks in the current file.
     */
    stageRemainingInFile() {
        const file = this.files[this.currentFileIndex];
        if (!file)
            return;
        for (let i = this.currentHunkIndex; i < file.hunks.length; i++) {
            if (file.hunks[i].status === 'undecided') {
                file.hunks[i].status = 'stage';
            }
        }
    }
    /**
     * Skip all remaining hunks in the current file.
     */
    skipRemainingInFile() {
        const file = this.files[this.currentFileIndex];
        if (!file)
            return;
        for (let i = this.currentHunkIndex; i < file.hunks.length; i++) {
            if (file.hunks[i].status === 'undecided') {
                file.hunks[i].status = 'skip';
            }
        }
    }
    /**
     * Split the current hunk into smaller hunks.
     *
     * @returns Array of new hunks, or null if the hunk cannot be split
     */
    splitCurrentHunk() {
        const current = this.getCurrentHunk();
        if (!current || !current.splittable) {
            return null;
        }
        const subHunks = splitHunk(current.hunk);
        if (subHunks.length <= 1) {
            return null;
        }
        // Replace current hunk with split hunks
        const file = this.files[this.currentFileIndex];
        const newHunks = subHunks.map((hunk, idx) => ({
            hunk,
            filePath: current.filePath,
            index: current.index + idx,
            status: 'undecided',
            splittable: this.isHunkSplittable(hunk),
            parentIndex: current.index
        }));
        // Replace in the array
        file.hunks.splice(this.currentHunkIndex, 1, ...newHunks);
        // Update indices for subsequent hunks
        for (let i = this.currentHunkIndex + newHunks.length; i < file.hunks.length; i++) {
            file.hunks[i].index = i;
        }
        return newHunks;
    }
    /**
     * Get a formatted display of the current hunk.
     *
     * @returns Formatted string showing the hunk with colors/markers
     */
    formatCurrentHunk() {
        const hunk = this.getCurrentHunk();
        if (!hunk)
            return '';
        const file = this.getCurrentFile();
        const header = file ? `@@ ${file.path} @@\n` : '';
        return header + formatHunkForDisplay(hunk.hunk);
    }
    /**
     * Get the progress string showing position in the staging process.
     *
     * @returns Progress string like "(1/3) Stage this hunk?"
     */
    getProgressString() {
        const totalHunks = this.files.reduce((sum, f) => sum + f.hunks.length, 0);
        let currentPosition = 0;
        for (let f = 0; f < this.currentFileIndex; f++) {
            currentPosition += this.files[f].hunks.length;
        }
        currentPosition += this.currentHunkIndex + 1;
        return `(${currentPosition}/${totalHunks})`;
    }
    /**
     * Get all hunks marked for staging.
     *
     * @returns Array of hunks to be staged
     */
    getStagedHunks() {
        const staged = [];
        for (const file of this.files) {
            for (const hunk of file.hunks) {
                if (hunk.status === 'stage') {
                    staged.push(hunk);
                }
            }
        }
        return staged;
    }
    /**
     * Get all hunks marked as skipped.
     *
     * @returns Array of skipped hunks
     */
    getSkippedHunks() {
        const skipped = [];
        for (const file of this.files) {
            for (const hunk of file.hunks) {
                if (hunk.status === 'skip') {
                    skipped.push(hunk);
                }
            }
        }
        return skipped;
    }
    /**
     * Check if there are any remaining undecided hunks.
     *
     * @returns true if there are undecided hunks
     */
    hasUndecidedHunks() {
        for (const file of this.files) {
            for (const hunk of file.hunks) {
                if (hunk.status === 'undecided') {
                    return true;
                }
            }
        }
        return false;
    }
    /**
     * Generate patch content for staged hunks only.
     *
     * @returns Patch string containing only staged hunks
     */
    generateStagedPatch() {
        const patches = [];
        for (const file of this.files) {
            const stagedHunks = file.hunks.filter(h => h.status === 'stage');
            if (stagedHunks.length === 0)
                continue;
            const patch = {
                oldPath: file.patch.oldPath,
                newPath: file.patch.newPath,
                oldMode: file.patch.oldMode,
                newMode: file.patch.newMode,
                isNewFile: file.patch.isNewFile,
                isDeletedFile: file.patch.isDeletedFile,
                hunks: stagedHunks.map(h => h.hunk)
            };
            patches.push(formatPatch(patch));
        }
        return patches.join('\n');
    }
    /**
     * Run the interactive staging session.
     *
     * @param options - Interactive options including prompt callback
     * @returns Result of the interactive session
     */
    async run(options) {
        const { mode, prompt, output } = options;
        if (!prompt || !output) {
            throw new Error('Interactive staging requires prompt and output callbacks');
        }
        // Process each hunk
        while (true) {
            const current = this.getCurrentHunk();
            if (!current)
                break;
            const file = this.getCurrentFile();
            if (!file)
                break;
            // Handle binary files
            if (file.isBinary) {
                output(`Binary file: ${file.path}`);
                const answer = await prompt(`Stage binary file? [y,n,q,a,d,?] `);
                const action = answer.toLowerCase().trim();
                switch (action) {
                    case 'y':
                        current.status = 'stage';
                        break;
                    case 'n':
                        current.status = 'skip';
                        break;
                    case 'q':
                        return this.buildResult(false);
                    case 'a':
                        this.stageRemainingInFile();
                        break;
                    case 'd':
                        this.skipRemainingInFile();
                        break;
                    case '?':
                        output(getHelpText());
                        continue;
                }
                if (!this.nextHunk())
                    break;
                continue;
            }
            // Display current hunk
            output(this.getProgressString());
            output(this.formatCurrentHunk());
            // Get user action
            const promptText = mode === 'add'
                ? 'Stage this hunk [y,n,q,a,d,s,e,?]? '
                : 'Unstage this hunk [y,n,q,a,d,s,e,?]? ';
            const answer = await prompt(promptText);
            const action = answer.toLowerCase().trim();
            switch (action) {
                case 'y':
                    current.status = 'stage';
                    if (!this.nextHunk())
                        break;
                    break;
                case 'n':
                    current.status = 'skip';
                    if (!this.nextHunk())
                        break;
                    break;
                case 'q':
                    // Mark all remaining as skip
                    while (this.hasUndecidedHunks()) {
                        this.setCurrentHunkStatus('skip');
                        if (!this.nextHunk())
                            break;
                    }
                    return this.buildResult(false);
                case 'a':
                    this.stageRemainingInFile();
                    if (!this.nextHunk())
                        break;
                    break;
                case 'd':
                    this.skipRemainingInFile();
                    if (!this.nextHunk())
                        break;
                    break;
                case 's':
                    if (current.splittable) {
                        const split = this.splitCurrentHunk();
                        if (split) {
                            output(`Split into ${split.length} hunks.`);
                        }
                        else {
                            output('Cannot split this hunk further.');
                        }
                    }
                    else {
                        output('Cannot split this hunk.');
                    }
                    break;
                case 'e':
                    output('Manual hunk editing not yet implemented.');
                    break;
                case 'k':
                    if (!this.findPreviousUndecided()) {
                        output('No previous undecided hunk.');
                    }
                    break;
                case 'j':
                    if (!this.findNextUndecided()) {
                        output('No next undecided hunk.');
                    }
                    break;
                case 'g':
                    const hunkNum = await prompt('Go to hunk number: ');
                    const num = parseInt(hunkNum, 10);
                    if (!isNaN(num) && num > 0) {
                        let found = false;
                        let count = 0;
                        for (let f = 0; f < this.files.length && !found; f++) {
                            for (let h = 0; h < this.files[f].hunks.length && !found; h++) {
                                count++;
                                if (count === num) {
                                    this.goToHunk(f, h);
                                    found = true;
                                }
                            }
                        }
                        if (!found) {
                            output(`Hunk ${num} not found.`);
                        }
                    }
                    break;
                case '/':
                    output('Hunk search not yet implemented.');
                    break;
                case '?':
                default:
                    output(getHelpText());
                    break;
            }
            // Check if we've processed all hunks
            if (!this.hasUndecidedHunks()) {
                break;
            }
        }
        return this.buildResult(true);
    }
    /**
     * Build the final result object.
     */
    buildResult(completed) {
        return {
            staged: this.getStagedHunks(),
            skipped: this.getSkippedHunks(),
            completed,
            filesProcessed: this.files.length
        };
    }
}
// ============================================================================
// Hunk Manipulation Functions
// ============================================================================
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
export function splitHunk(hunk, contextLines = 3) {
    const result = [];
    // Find split points (context lines between changes)
    const changeGroups = [];
    let inChange = false;
    let groupStart = -1;
    for (let i = 0; i < hunk.lines.length; i++) {
        const line = hunk.lines[i];
        const isChange = line.type === 'addition' || line.type === 'deletion';
        if (isChange && !inChange) {
            inChange = true;
            groupStart = i;
        }
        else if (!isChange && inChange) {
            changeGroups.push({ start: groupStart, end: i - 1 });
            inChange = false;
        }
    }
    // Handle change at end of hunk
    if (inChange) {
        changeGroups.push({ start: groupStart, end: hunk.lines.length - 1 });
    }
    // If only one change group, can't split
    if (changeGroups.length <= 1) {
        return [hunk];
    }
    // Create sub-hunks for each change group
    let currentOldLine = hunk.oldStart;
    let currentNewLine = hunk.newStart;
    for (let g = 0; g < changeGroups.length; g++) {
        const group = changeGroups[g];
        // Determine start (with context)
        const contextStart = Math.max(0, group.start - contextLines);
        // Determine end (with context)
        const nextGroupStart = g < changeGroups.length - 1 ? changeGroups[g + 1].start : hunk.lines.length;
        const contextEnd = Math.min(hunk.lines.length - 1, group.end + contextLines);
        // Don't overlap with next group's context
        const effectiveEnd = Math.min(contextEnd, nextGroupStart - 1);
        // Extract lines
        const subLines = hunk.lines.slice(contextStart, effectiveEnd + 1);
        // Calculate line numbers
        let oldCount = 0;
        let newCount = 0;
        // Count lines before this group
        for (let i = 0; i < contextStart; i++) {
            const line = hunk.lines[i];
            if (line.type === 'context' || line.type === 'deletion') {
                currentOldLine++;
            }
            if (line.type === 'context' || line.type === 'addition') {
                currentNewLine++;
            }
        }
        // Count lines in this sub-hunk
        for (const line of subLines) {
            if (line.type === 'context' || line.type === 'deletion') {
                oldCount++;
            }
            if (line.type === 'context' || line.type === 'addition') {
                newCount++;
            }
        }
        const subHunk = {
            oldStart: currentOldLine,
            oldCount,
            newStart: currentNewLine,
            newCount,
            header: hunk.header,
            lines: subLines.map(l => ({ ...l }))
        };
        result.push(subHunk);
        // Update line counters for next iteration
        for (const line of subLines) {
            if (line.type === 'context' || line.type === 'deletion') {
                currentOldLine++;
            }
            if (line.type === 'context' || line.type === 'addition') {
                currentNewLine++;
            }
        }
    }
    return result;
}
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
export function editHunk(hunk, editedText) {
    // Parse the edited text
    const lines = [];
    for (const line of editedText.split('\n')) {
        if (!line)
            continue;
        // Skip hunk header lines
        if (line.startsWith('@@'))
            continue;
        const prefix = line[0];
        const content = line.substring(1);
        switch (prefix) {
            case ' ':
                lines.push({ type: 'context', content });
                break;
            case '+':
                lines.push({ type: 'addition', content });
                break;
            case '-':
                lines.push({ type: 'deletion', content });
                break;
            case '\\':
                // No newline marker - mark previous line
                if (lines.length > 0) {
                    lines[lines.length - 1].noNewline = true;
                }
                break;
            default:
                // Invalid line
                return null;
        }
    }
    if (lines.length === 0) {
        return null;
    }
    // Calculate new counts
    let oldCount = 0;
    let newCount = 0;
    for (const line of lines) {
        if (line.type === 'context' || line.type === 'deletion') {
            oldCount++;
        }
        if (line.type === 'context' || line.type === 'addition') {
            newCount++;
        }
    }
    return {
        oldStart: hunk.oldStart,
        oldCount,
        newStart: hunk.newStart,
        newCount,
        header: hunk.header,
        lines
    };
}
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
export function formatHunkForDisplay(hunk) {
    const lines = [];
    // Hunk header
    const header = hunk.header ? ` ${hunk.header}` : '';
    lines.push(`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@${header}`);
    // Hunk lines
    for (const line of hunk.lines) {
        switch (line.type) {
            case 'context':
                lines.push(` ${line.content}`);
                break;
            case 'addition':
                lines.push(`+${line.content}`);
                break;
            case 'deletion':
                lines.push(`-${line.content}`);
                break;
        }
        if (line.noNewline) {
            lines.push('\\ No newline at end of file');
        }
    }
    return lines.join('\n');
}
/**
 * Get help text for interactive staging commands.
 *
 * @returns Help text string
 */
export function getHelpText() {
    return `
y - stage this hunk
n - do not stage this hunk
q - quit; do not stage this hunk or any of the remaining ones
a - stage this hunk and all later hunks in the file
d - do not stage this hunk or any of the later hunks in the file
s - split the current hunk into smaller hunks
e - manually edit the current hunk
k - leave this hunk undecided, see previous undecided hunk
j - leave this hunk undecided, see next undecided hunk
g - select a hunk to go to
/ - search for a hunk matching the given regex
? - print help
`.trim();
}
// ============================================================================
// High-level API
// ============================================================================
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
export async function stageHunksInteractively(cwd, diffOutput, options) {
    const stager = new InteractiveStager(cwd, diffOutput);
    return stager.run(options);
}
/**
 * Create a patch containing only selected hunks.
 *
 * @description Filters hunks from a full diff to create a partial patch.
 *
 * @param fullPatch - Full patch string
 * @param selectedHunks - Indices of hunks to include
 * @returns Filtered patch string
 */
export function createPartialPatch(fullPatch, selectedHunks) {
    const patches = parsePatch(fullPatch);
    const resultPatches = [];
    for (const patch of patches) {
        const filePath = patch.newPath || patch.oldPath || '';
        const selected = selectedHunks.get(filePath);
        if (!selected || selected.length === 0) {
            continue;
        }
        const filteredHunks = patch.hunks.filter((_, idx) => selected.includes(idx));
        if (filteredHunks.length === 0) {
            continue;
        }
        const filteredPatch = {
            ...patch,
            hunks: filteredHunks
        };
        resultPatches.push(formatPatch(filteredPatch));
    }
    return resultPatches.join('\n');
}
/**
 * Check if a file is binary based on its content.
 *
 * @description Checks for null bytes or other binary indicators.
 *
 * @param content - File content to check
 * @returns true if the file appears to be binary
 */
export function isBinaryContent(content) {
    // Check for null bytes (common in binary files)
    if (Buffer.isBuffer(content)) {
        for (let i = 0; i < Math.min(content.length, 8000); i++) {
            if (content[i] === 0) {
                return true;
            }
        }
    }
    else {
        // String content - check for null characters
        for (let i = 0; i < Math.min(content.length, 8000); i++) {
            if (content.charCodeAt(i) === 0) {
                return true;
            }
        }
    }
    return false;
}
//# sourceMappingURL=interactive.js.map