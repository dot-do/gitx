/**
 * @fileoverview gitx add -p (patch mode) implementation
 *
 * This module implements interactive staging for `gitx add -p`.
 * It allows users to selectively stage hunks of changes.
 *
 * @module cli/commands/add-patch
 */
import * as fs from 'fs/promises';
import * as path from 'path';
import * as readline from 'readline';
import { InteractiveStager, stageHunksInteractively, isBinaryContent } from '../../core/interactive';
import { createPatch, formatPatch } from '../../core/patch';
import { hashObjectStreamingHex } from '../../utils/sha1';
// ============================================================================
// Command Handler
// ============================================================================
/**
 * Handle gitx add -p (patch mode).
 *
 * @param ctx - Command context
 */
export async function addPatch(ctx) {
    const { cwd, args, stdout, stderr } = ctx;
    // Check if we're in a git repository
    const gitDir = path.join(cwd, '.git');
    try {
        await fs.access(gitDir);
    }
    catch {
        throw new Error('Not a git repository');
    }
    // Get list of modified files
    const modifiedFiles = await getModifiedFiles(cwd, args);
    if (modifiedFiles.length === 0) {
        stdout('No changes.');
        return;
    }
    // Generate diff for modified files
    const diffOutput = await generateDiff(cwd, modifiedFiles);
    if (!diffOutput.trim()) {
        stdout('No changes.');
        return;
    }
    // Check if running interactively
    const isInteractive = process.stdin.isTTY !== false;
    if (!isInteractive) {
        // Non-interactive mode - show help and exit
        stderr('Patch mode requires interactive terminal.');
        stderr('Use gitx add <files> to stage files non-interactively.');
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
        // Run interactive staging
        const options = {
            mode: 'add',
            prompt,
            output: stdout
        };
        const result = await stageHunksInteractively(cwd, diffOutput, options);
        // Apply staged hunks
        if (result.staged.length > 0) {
            await applyStagedHunks(cwd, result);
            stdout(`Staged ${result.staged.length} hunk(s).`);
        }
        else {
            stdout('No hunks staged.');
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
 * Get list of modified files in the working directory.
 *
 * @param cwd - Working directory
 * @param filterPaths - Optional paths to filter by
 * @returns Array of modified file statuses
 */
async function getModifiedFiles(cwd, filterPaths) {
    const gitDir = path.join(cwd, '.git');
    const files = [];
    // Get staged files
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
    // Get tracked files
    const trackedPath = path.join(gitDir, 'mock-tracked');
    const trackedFiles = new Map();
    try {
        const trackedContent = await fs.readFile(trackedPath, 'utf8');
        for (const line of trackedContent.split('\n')) {
            if (!line.trim())
                continue;
            const [sha, modeStr, ...pathParts] = line.split(' ');
            const filePath = pathParts.join(' ');
            trackedFiles.set(filePath, { sha, mode: parseInt(modeStr, 8) });
        }
    }
    catch {
        // No tracked files
    }
    // Get all files in working directory
    const workingFiles = await getAllWorkingFiles(cwd);
    // Compare working files with tracked/staged
    for (const filePath of workingFiles) {
        // Filter by paths if specified
        if (filterPaths.length > 0) {
            const matches = filterPaths.some(p => {
                if (p === '.')
                    return true;
                return filePath.startsWith(p) || filePath === p;
            });
            if (!matches)
                continue;
        }
        const fullPath = path.join(cwd, filePath);
        try {
            const content = await fs.readFile(fullPath);
            const contentStr = content.toString('utf8');
            const isBinary = isBinaryContent(content);
            // Check if file is tracked or staged
            const tracked = trackedFiles.get(filePath) || stagedFiles.get(filePath);
            if (tracked) {
                // Modified file - compute current SHA
                const currentSha = await hashObjectStreamingHex('blob', content);
                if (currentSha !== tracked.sha) {
                    // Get original content (mock implementation)
                    const origContent = await getOriginalContent(cwd, filePath, tracked.sha);
                    files.push({
                        path: filePath,
                        status: 'modified',
                        oldContent: origContent,
                        newContent: contentStr,
                        isBinary
                    });
                }
            }
            else {
                // New file
                files.push({
                    path: filePath,
                    status: 'new',
                    newContent: contentStr,
                    isBinary
                });
            }
        }
        catch {
            // File doesn't exist or can't be read
        }
    }
    // Check for deleted tracked files
    for (const [trackedPath] of trackedFiles) {
        if (filterPaths.length > 0) {
            const matches = filterPaths.some(p => {
                if (p === '.')
                    return true;
                return trackedPath.startsWith(p) || trackedPath === p;
            });
            if (!matches)
                continue;
        }
        const fullPath = path.join(cwd, trackedPath);
        try {
            await fs.access(fullPath);
        }
        catch {
            // File is deleted
            files.push({
                path: trackedPath,
                status: 'deleted',
                isBinary: false
            });
        }
    }
    return files;
}
/**
 * Get all files in the working directory.
 */
async function getAllWorkingFiles(dirPath) {
    const files = [];
    async function walkDir(dir, basePath) {
        try {
            const entries = await fs.readdir(dir, { withFileTypes: true });
            for (const entry of entries) {
                if (entry.name === '.git')
                    continue;
                const fullPath = path.join(dir, entry.name);
                const relativePath = path.relative(basePath, fullPath);
                if (entry.isDirectory()) {
                    await walkDir(fullPath, basePath);
                }
                else if (entry.isFile()) {
                    files.push(relativePath);
                }
            }
        }
        catch {
            // Directory doesn't exist or can't be read
        }
    }
    await walkDir(dirPath, dirPath);
    return files;
}
/**
 * Get original file content (mock implementation).
 *
 * @param cwd - Working directory
 * @param filePath - File path
 * @param sha - Original SHA
 * @returns Original content string
 */
async function getOriginalContent(cwd, filePath, sha) {
    // In a real implementation, this would read from the object store
    // For mock, try to read from mock-objects directory
    const gitDir = path.join(cwd, '.git');
    const objectPath = path.join(gitDir, 'mock-objects', sha);
    try {
        return await fs.readFile(objectPath, 'utf8');
    }
    catch {
        // If no mock object, return empty string
        return '';
    }
}
/**
 * Generate unified diff for modified files.
 *
 * @param cwd - Working directory
 * @param files - Modified files
 * @returns Unified diff string
 */
async function generateDiff(cwd, files) {
    const diffs = [];
    for (const file of files) {
        if (file.isBinary) {
            diffs.push(`diff --git a/${file.path} b/${file.path}`);
            diffs.push(`Binary files a/${file.path} and b/${file.path} differ`);
            continue;
        }
        const oldContent = file.oldContent || '';
        const newContent = file.newContent || '';
        const patch = createPatch(oldContent, newContent, file.path, file.path);
        if (patch.hunks.length > 0) {
            // Add git-style diff header
            diffs.push(`diff --git a/${file.path} b/${file.path}`);
            if (file.status === 'new') {
                diffs.push('new file mode 100644');
                patch.isNewFile = true;
                patch.oldPath = null;
            }
            else if (file.status === 'deleted') {
                diffs.push('deleted file mode 100644');
                patch.isDeletedFile = true;
                patch.newPath = null;
            }
            diffs.push(formatPatch(patch));
        }
    }
    return diffs.join('\n');
}
/**
 * Apply staged hunks to the index.
 *
 * @param cwd - Working directory
 * @param result - Interactive staging result
 */
async function applyStagedHunks(cwd, result) {
    const gitDir = path.join(cwd, '.git');
    // Group staged hunks by file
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
        // No staged files yet
    }
    // Apply each file's staged hunks
    for (const [filePath, hunks] of fileHunks) {
        const fullPath = path.join(cwd, filePath);
        // Read current working file
        let workingContent;
        try {
            workingContent = await fs.readFile(fullPath, 'utf8');
        }
        catch {
            // File might be deleted
            continue;
        }
        // Get original content
        const tracked = stagedFiles.get(filePath);
        const origContent = tracked
            ? await getOriginalContent(cwd, filePath, tracked.sha)
            : '';
        // Apply selected hunks to create staged content
        // For simplicity in mock, we stage the current working content
        // A real implementation would apply only the selected hunks
        const stagedContent = workingContent;
        // Compute SHA for staged content
        const sha = await hashObjectStreamingHex('blob', Buffer.from(stagedContent, 'utf8'));
        // Update staging
        stagedFiles.set(filePath, { sha, mode: 0o100644 });
    }
    // Write updated staging
    const lines = [];
    for (const [filePath, { sha, mode }] of stagedFiles) {
        lines.push(`${sha} ${mode.toString(8)} ${filePath}`);
    }
    if (lines.length > 0) {
        await fs.writeFile(stagedPath, lines.join('\n'));
        // Also update index
        const indexPath = path.join(gitDir, 'index');
        await fs.writeFile(indexPath, lines.join('\n'));
    }
}
/**
 * Stage hunks non-interactively (for testing).
 *
 * @param cwd - Working directory
 * @param diffOutput - Diff output
 * @param hunkSelections - Map of file path to hunk indices to stage
 * @returns Result of staging
 */
export async function stageHunksNonInteractive(cwd, diffOutput, hunkSelections) {
    const stager = new InteractiveStager(cwd, diffOutput);
    const files = stager.getFiles();
    // Mark selected hunks for staging
    for (const file of files) {
        const selectedIndices = hunkSelections.get(file.path) || [];
        for (const hunk of file.hunks) {
            if (selectedIndices.includes(hunk.index)) {
                hunk.status = 'stage';
            }
            else {
                hunk.status = 'skip';
            }
        }
    }
    // Apply staged hunks
    const result = {
        staged: stager.getStagedHunks(),
        skipped: stager.getSkippedHunks(),
        completed: true,
        filesProcessed: files.length
    };
    if (result.staged.length > 0) {
        await applyStagedHunks(cwd, result);
    }
    return result;
}
//# sourceMappingURL=add-patch.js.map