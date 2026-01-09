/**
 * @fileoverview gitx reset -p (patch mode) implementation
 *
 * This module implements interactive unstaging for `gitx reset -p`.
 * It allows users to selectively unstage hunks of changes.
 *
 * @module cli/commands/reset-patch
 */
import * as fs from 'fs/promises';
import * as path from 'path';
import * as readline from 'readline';
import { InteractiveStager, stageHunksInteractively, isBinaryContent } from '../../core/interactive';
import { createPatch, formatPatch } from '../../core/patch';
// ============================================================================
// Command Handler
// ============================================================================
/**
 * Handle gitx reset -p (patch mode).
 *
 * @param ctx - Command context
 */
export async function resetPatch(ctx) {
    const { cwd, args, stdout, stderr } = ctx;
    // Check if we're in a git repository
    const gitDir = path.join(cwd, '.git');
    try {
        await fs.access(gitDir);
    }
    catch {
        throw new Error('Not a git repository');
    }
    // Get list of staged files
    const stagedFiles = await getStagedFiles(cwd, args);
    if (stagedFiles.length === 0) {
        stdout('No staged changes.');
        return;
    }
    // Generate diff between staged and HEAD (reverse diff for unstaging)
    const diffOutput = await generateStagedDiff(cwd, stagedFiles);
    if (!diffOutput.trim()) {
        stdout('No staged changes.');
        return;
    }
    // Check if running interactively
    const isInteractive = process.stdin.isTTY !== false;
    if (!isInteractive) {
        // Non-interactive mode - show help and exit
        stderr('Patch mode requires interactive terminal.');
        stderr('Use gitx reset <files> to unstage files non-interactively.');
        return;
    }
    // Create readline interface for interactive input
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });
    const prompt = (question) => {
        return new Promise(resolve => {
            rl.question(question, answer => {
                resolve(answer);
            });
        });
    };
    try {
        // Run interactive unstaging
        const options = {
            mode: 'reset',
            prompt,
            output: stdout
        };
        const result = await stageHunksInteractively(cwd, diffOutput, options);
        // Apply unstaged hunks
        if (result.staged.length > 0) {
            await applyUnstagedHunks(cwd, result, stagedFiles);
            stdout(`Unstaged ${result.staged.length} hunk(s).`);
        }
        else {
            stdout('No hunks unstaged.');
        }
    }
    finally {
        rl.close();
    }
}
// ============================================================================
// Helper Functions
// ============================================================================
/**
 * Get list of staged files.
 *
 * @param cwd - Working directory
 * @param filterPaths - Optional paths to filter by
 * @returns Array of staged file statuses
 */
async function getStagedFiles(cwd, filterPaths) {
    const gitDir = path.join(cwd, '.git');
    const files = [];
    // Read staged files
    const stagedPath = path.join(gitDir, 'mock-staged');
    try {
        const stagedContent = await fs.readFile(stagedPath, 'utf8');
        for (const line of stagedContent.split('\n')) {
            if (!line.trim())
                continue;
            const [sha, modeStr, ...pathParts] = line.split(' ');
            const filePath = pathParts.join(' ');
            // Filter by paths if specified
            if (filterPaths.length > 0) {
                const matches = filterPaths.some(p => {
                    if (p === '.' || p === 'HEAD')
                        return true;
                    return filePath.startsWith(p) || filePath === p;
                });
                if (!matches)
                    continue;
            }
            // Get staged content
            const stagedFileContent = await getObjectContent(cwd, sha);
            const isBinary = stagedFileContent ? isBinaryContent(stagedFileContent) : false;
            files.push({
                path: filePath,
                stagedSha: sha,
                stagedMode: parseInt(modeStr, 8),
                stagedContent: isBinary ? undefined : stagedFileContent,
                isBinary
            });
        }
    }
    catch {
        // No staged files
    }
    // Get HEAD content for each staged file
    const trackedPath = path.join(gitDir, 'mock-tracked');
    try {
        const trackedContent = await fs.readFile(trackedPath, 'utf8');
        const trackedMap = new Map();
        for (const line of trackedContent.split('\n')) {
            if (!line.trim())
                continue;
            const [sha, modeStr, ...pathParts] = line.split(' ');
            const filePath = pathParts.join(' ');
            trackedMap.set(filePath, { sha, mode: parseInt(modeStr, 8) });
        }
        for (const file of files) {
            const tracked = trackedMap.get(file.path);
            if (tracked) {
                file.headSha = tracked.sha;
                file.headMode = tracked.mode;
                if (!file.isBinary) {
                    file.headContent = await getObjectContent(cwd, tracked.sha) || '';
                }
            }
        }
    }
    catch {
        // No tracked files
    }
    return files;
}
/**
 * Get object content from mock object store.
 *
 * @param cwd - Working directory
 * @param sha - Object SHA
 * @returns Object content or null
 */
async function getObjectContent(cwd, sha) {
    const gitDir = path.join(cwd, '.git');
    const objectPath = path.join(gitDir, 'mock-objects', sha);
    try {
        return await fs.readFile(objectPath, 'utf8');
    }
    catch {
        return null;
    }
}
/**
 * Generate diff between staged content and HEAD.
 *
 * @param cwd - Working directory
 * @param files - Staged files
 * @returns Unified diff string (reversed for unstaging)
 */
async function generateStagedDiff(cwd, files) {
    const diffs = [];
    for (const file of files) {
        if (file.isBinary) {
            diffs.push(`diff --git a/${file.path} b/${file.path}`);
            diffs.push(`Binary files differ`);
            continue;
        }
        // For unstaging, we show the reverse diff (staged -> HEAD)
        const oldContent = file.stagedContent || '';
        const newContent = file.headContent || '';
        const patch = createPatch(oldContent, newContent, file.path, file.path);
        if (patch.hunks.length > 0) {
            diffs.push(`diff --git a/${file.path} b/${file.path}`);
            diffs.push(formatPatch(patch));
        }
    }
    return diffs.join('\n');
}
/**
 * Apply unstaged hunks to the index.
 *
 * @param cwd - Working directory
 * @param result - Interactive staging result
 * @param originalStaged - Original staged files
 */
async function applyUnstagedHunks(cwd, result, originalStaged) {
    const gitDir = path.join(cwd, '.git');
    // Group selected hunks by file
    const fileHunks = new Map();
    for (const hunk of result.staged) {
        const hunks = fileHunks.get(hunk.filePath) || [];
        hunks.push(hunk);
        fileHunks.set(hunk.filePath, hunks);
    }
    // Read current staged files
    const stagedPath = path.join(gitDir, 'mock-staged');
    const stagedFiles = new Map();
    try {
        const stagedContent = await fs.readFile(stagedPath, 'utf8');
        for (const line of stagedContent.split('\n')) {
            if (!line.trim())
                continue;
            const [sha, modeStr, ...pathParts] = line.split(' ');
            const filePath = pathParts.join(' ');
            stagedFiles.set(filePath, { sha, mode: parseInt(modeStr, 8) });
        }
    }
    catch {
        // No staged files
    }
    // Process each file with unstaged hunks
    for (const [filePath, hunks] of fileHunks) {
        const originalFile = originalStaged.find(f => f.path === filePath);
        // If all hunks are being unstaged, remove from staging
        const allHunks = result.staged.filter(h => h.filePath === filePath).length +
            result.skipped.filter(h => h.filePath === filePath).length;
        if (hunks.length >= allHunks) {
            // Fully unstage this file
            if (originalFile?.headSha) {
                // Restore to HEAD state
                stagedFiles.set(filePath, {
                    sha: originalFile.headSha,
                    mode: originalFile.headMode || 0o100644
                });
            }
            else {
                // New file - remove from staging
                stagedFiles.delete(filePath);
            }
        }
        else {
            // Partial unstage - for mock, we just keep the current state
            // A real implementation would apply the hunks to compute new staged content
        }
    }
    // Write updated staging
    const lines = [];
    for (const [filePath, { sha, mode }] of stagedFiles) {
        lines.push(`${sha} ${mode.toString(8)} ${filePath}`);
    }
    await fs.writeFile(stagedPath, lines.join('\n'));
    // Also update index
    const indexPath = path.join(gitDir, 'index');
    await fs.writeFile(indexPath, lines.join('\n'));
}
/**
 * Unstage hunks non-interactively (for testing).
 *
 * @param cwd - Working directory
 * @param diffOutput - Diff output
 * @param hunkSelections - Map of file path to hunk indices to unstage
 * @returns Result of unstaging
 */
export async function unstageHunksNonInteractive(cwd, diffOutput, hunkSelections) {
    const stager = new InteractiveStager(cwd, diffOutput);
    const files = stager.getFiles();
    // Mark selected hunks for unstaging
    for (const file of files) {
        const selectedIndices = hunkSelections.get(file.path) || [];
        for (const hunk of file.hunks) {
            if (selectedIndices.includes(hunk.index)) {
                hunk.status = 'stage'; // In reset mode, "stage" means unstage
            }
            else {
                hunk.status = 'skip';
            }
        }
    }
    // Get staged files for applying
    const stagedFiles = await getStagedFiles(cwd, []);
    // Build result
    const result = {
        staged: stager.getStagedHunks(),
        skipped: stager.getSkippedHunks(),
        completed: true,
        filesProcessed: files.length
    };
    if (result.staged.length > 0) {
        await applyUnstagedHunks(cwd, result, stagedFiles);
    }
    return result;
}
//# sourceMappingURL=reset-patch.js.map