/**
 * @fileoverview git_status MCP tool implementation
 * @module mcp/tools/git-status
 */
import { getCurrentBranch } from '../../ops/branch';
import { DiffStatus } from '../../ops/tree-diff';
import { resolveRepositoryContext, getStatusText, flattenTree, } from './types';
/**
 * git_status tool - Get the current status of a git repository
 */
export const gitStatusTool = {
    name: 'git_status',
    description: 'Get the current status of a git repository, showing staged, unstaged, and untracked files',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            short: {
                type: 'boolean',
                description: 'Show short-format output',
            },
        },
    },
    handler: async (params, context) => {
        const { short } = params;
        const ctx = resolveRepositoryContext(context);
        // If no repository context, return mock response for backward compatibility
        if (!ctx) {
            return {
                content: [
                    {
                        type: 'text',
                        text: 'No repository context available. Set repository context with setRepositoryContext().',
                    },
                ],
                isError: true,
            };
        }
        try {
            // Get current branch
            const currentBranch = await getCurrentBranch(ctx.refStore);
            // Get HEAD commit SHA
            const headRef = await ctx.refStore.getSymbolicRef('HEAD');
            let headSha = null;
            if (headRef) {
                headSha = await ctx.refStore.getRef(headRef);
            }
            else {
                headSha = await ctx.refStore.getHead();
            }
            // Build status output
            const lines = [];
            if (!short) {
                if (currentBranch) {
                    lines.push(`On branch ${currentBranch}`);
                }
                else {
                    lines.push(`HEAD detached at ${headSha?.slice(0, 7) || 'unknown'}`);
                }
                lines.push('');
            }
            // Get index entries
            const indexEntries = ctx.index ? await ctx.index.getEntries() : [];
            // Build maps for efficient lookup
            const indexByPath = new Map();
            const conflictedPaths = new Set();
            for (const entry of indexEntries) {
                if (entry.stage > 0) {
                    conflictedPaths.add(entry.path);
                }
                else {
                    indexByPath.set(entry.path, { mode: entry.mode, sha: entry.sha, stage: entry.stage });
                }
            }
            // Get HEAD tree entries (flattened)
            const headTreeEntries = new Map();
            if (headSha) {
                const headCommit = await ctx.objectStore.getCommit(headSha);
                if (headCommit) {
                    await flattenTree(ctx.objectStore, headCommit.tree, '', headTreeEntries);
                }
            }
            // Get workdir files
            const workdirFiles = ctx.workdir ? await ctx.workdir.getFiles() : [];
            const workdirByPath = new Map();
            for (const file of workdirFiles) {
                // Filter out node_modules
                if (!file.path.startsWith('node_modules/') && !file.path.includes('/node_modules/')) {
                    workdirByPath.set(file.path, { mode: file.mode, sha: file.sha });
                }
            }
            const statusEntries = [];
            const processedPaths = new Set();
            // Track added and deleted files for rename detection
            const addedFiles = [];
            const deletedFiles = [];
            // Process index entries for staged changes
            for (const [path, indexEntry] of indexByPath) {
                processedPaths.add(path);
                const headEntry = headTreeEntries.get(path);
                const workdirEntry = workdirByPath.get(path);
                let stagedStatus = null;
                let unstagedStatus = null;
                // Compare index vs HEAD for staged changes
                if (!headEntry) {
                    // New file in index
                    stagedStatus = DiffStatus.ADDED;
                    addedFiles.push({ path, sha: indexEntry.sha });
                }
                else if (headEntry.sha !== indexEntry.sha) {
                    // Modified in index
                    stagedStatus = DiffStatus.MODIFIED;
                }
                else if (headEntry.mode !== indexEntry.mode) {
                    // Mode change in index
                    stagedStatus = DiffStatus.MODIFIED;
                }
                // Compare workdir vs index for unstaged changes
                if (workdirEntry) {
                    if (workdirEntry.sha !== indexEntry.sha) {
                        unstagedStatus = DiffStatus.MODIFIED;
                    }
                    else if (workdirEntry.mode !== indexEntry.mode) {
                        unstagedStatus = DiffStatus.MODIFIED;
                    }
                }
                else if (ctx.workdir) {
                    // File in index but not in workdir - deleted (not staged)
                    unstagedStatus = DiffStatus.DELETED;
                }
                if (stagedStatus || unstagedStatus) {
                    statusEntries.push({ path, stagedStatus, unstagedStatus, isUntracked: false, isConflicted: false });
                }
            }
            // Process HEAD entries not in index (staged deletions)
            // If file also exists in workdir, it will be added as untracked in the next loop
            for (const [path, headEntry] of headTreeEntries) {
                if (!processedPaths.has(path) && !indexByPath.has(path)) {
                    processedPaths.add(path);
                    deletedFiles.push({ path, sha: headEntry.sha });
                    statusEntries.push({
                        path,
                        stagedStatus: DiffStatus.DELETED,
                        unstagedStatus: null,
                        isUntracked: false,
                        isConflicted: false
                    });
                }
            }
            // Detect renames: an added file with the same SHA as a deleted file
            for (const added of addedFiles) {
                const matchingDeleted = deletedFiles.find(d => d.sha === added.sha);
                if (matchingDeleted) {
                    // Found a rename: remove the add and delete entries, add a rename entry
                    const addedIdx = statusEntries.findIndex(e => e.path === added.path && e.stagedStatus === DiffStatus.ADDED);
                    const deletedIdx = statusEntries.findIndex(e => e.path === matchingDeleted.path && e.stagedStatus === DiffStatus.DELETED);
                    if (addedIdx !== -1 && deletedIdx !== -1) {
                        // Remove both entries
                        statusEntries.splice(Math.max(addedIdx, deletedIdx), 1);
                        statusEntries.splice(Math.min(addedIdx, deletedIdx), 1);
                        // Add rename entry
                        statusEntries.push({
                            path: added.path,
                            stagedStatus: DiffStatus.RENAMED,
                            unstagedStatus: null,
                            isUntracked: false,
                            isConflicted: false,
                            renamedFrom: matchingDeleted.path
                        });
                    }
                }
            }
            // Process untracked files (in workdir but not in index)
            // This includes files that were deleted from index but exist in workdir with new content
            for (const [path] of workdirByPath) {
                if (!indexByPath.has(path)) {
                    // Check if this path was already added as a staged deletion
                    const existingEntry = statusEntries.find(e => e.path === path && e.stagedStatus === DiffStatus.DELETED);
                    if (existingEntry) {
                        // Mark it as also untracked (for long format, we'll show it in both sections)
                        existingEntry.isUntracked = true;
                    }
                    else if (!processedPaths.has(path)) {
                        // Pure untracked file
                        statusEntries.push({
                            path,
                            stagedStatus: null,
                            unstagedStatus: null,
                            isUntracked: true,
                            isConflicted: false
                        });
                    }
                }
            }
            // Add conflicted files
            for (const path of conflictedPaths) {
                if (!statusEntries.some(e => e.path === path)) {
                    statusEntries.push({
                        path,
                        stagedStatus: null,
                        unstagedStatus: null,
                        isUntracked: false,
                        isConflicted: true
                    });
                }
                else {
                    const entry = statusEntries.find(e => e.path === path);
                    if (entry)
                        entry.isConflicted = true;
                }
            }
            // Sort entries by path
            statusEntries.sort((a, b) => a.path.localeCompare(b.path));
            // Format output
            const stagedFiles = statusEntries.filter(e => e.stagedStatus && !e.isConflicted);
            const unstagedFiles = statusEntries.filter(e => e.unstagedStatus && !e.isConflicted);
            const untrackedFiles = statusEntries.filter(e => e.isUntracked);
            const conflictedFiles = statusEntries.filter(e => e.isConflicted);
            if (short) {
                // Short format output
                for (const entry of statusEntries) {
                    if (entry.isConflicted) {
                        lines.push(`UU ${entry.path}`);
                    }
                    else if (entry.stagedStatus && entry.isUntracked) {
                        // Entry is both staged (e.g., deleted) and untracked (new file with same name)
                        // Show both statuses on separate lines
                        lines.push(`${entry.stagedStatus}  ${entry.path}`);
                        lines.push(`?? ${entry.path}`);
                    }
                    else if (entry.isUntracked) {
                        lines.push(`?? ${entry.path}`);
                    }
                    else if (entry.stagedStatus === DiffStatus.RENAMED && entry.renamedFrom) {
                        lines.push(`R  ${entry.renamedFrom} -> ${entry.path}`);
                    }
                    else {
                        const x = entry.stagedStatus || ' ';
                        const y = entry.unstagedStatus || ' ';
                        lines.push(`${x}${y} ${entry.path}`);
                    }
                }
            }
            else {
                // Long format output
                if (conflictedFiles.length > 0) {
                    lines.push('Unmerged paths:');
                    lines.push('  (use "git add <file>..." to mark resolution)');
                    lines.push('');
                    for (const entry of conflictedFiles) {
                        lines.push(`        both modified:   ${entry.path}`);
                    }
                    lines.push('');
                }
                if (stagedFiles.length > 0) {
                    lines.push('Changes to be committed:');
                    lines.push('  (use "git restore --staged <file>..." to unstage)');
                    lines.push('');
                    for (const entry of stagedFiles) {
                        const statusText = getStatusText(entry.stagedStatus);
                        if (entry.stagedStatus === DiffStatus.RENAMED && entry.renamedFrom) {
                            lines.push(`        ${statusText}:   ${entry.renamedFrom} -> ${entry.path}`);
                        }
                        else {
                            lines.push(`        ${statusText}:   ${entry.path}`);
                        }
                    }
                    lines.push('');
                }
                if (unstagedFiles.length > 0) {
                    lines.push('Changes not staged for commit:');
                    lines.push('  (use "git add <file>..." to update what will be committed)');
                    lines.push('');
                    for (const entry of unstagedFiles) {
                        const statusText = getStatusText(entry.unstagedStatus);
                        lines.push(`        ${statusText}:   ${entry.path}`);
                    }
                    lines.push('');
                }
                if (untrackedFiles.length > 0) {
                    lines.push('Untracked files:');
                    lines.push('  (use "git add <file>..." to include in what will be committed)');
                    lines.push('');
                    for (const entry of untrackedFiles) {
                        lines.push(`        ${entry.path}`);
                    }
                    lines.push('');
                }
                // If no changes at all
                if (stagedFiles.length === 0 && unstagedFiles.length === 0 &&
                    untrackedFiles.length === 0 && conflictedFiles.length === 0) {
                    lines.push('nothing to commit, working tree clean');
                }
            }
            return {
                content: [
                    {
                        type: 'text',
                        text: lines.join('\n'),
                    },
                ],
                isError: false,
            };
        }
        catch (error) {
            return {
                content: [
                    {
                        type: 'text',
                        text: `Error getting status: ${error instanceof Error ? error.message : String(error)}`,
                    },
                ],
                isError: true,
            };
        }
    },
};
//# sourceMappingURL=git-status.js.map