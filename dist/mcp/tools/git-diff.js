/**
 * @fileoverview git_diff MCP tool implementation
 * @module mcp/tools/git-diff
 */
import { diffTrees, DiffStatus } from '../../ops/tree-diff';
import { resolveRepositoryContext, validateCommitRef, } from './types';
/**
 * git_diff tool - Show differences between commits, commit and working tree
 */
export const gitDiffTool = {
    name: 'git_diff',
    description: 'Show differences between commits, commit and working tree',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            staged: {
                type: 'boolean',
                description: 'Show staged changes (--cached)',
            },
            commit1: {
                type: 'string',
                description: 'First commit to compare',
            },
            commit2: {
                type: 'string',
                description: 'Second commit to compare',
            },
        },
    },
    handler: async (params, context) => {
        const { staged, commit1, commit2 } = params;
        const ctx = resolveRepositoryContext(context);
        // If no repository context, return error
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
            // Create diff store adapter
            const diffStore = {
                getTree: (sha) => ctx.objectStore.getTree(sha),
                getBlob: (sha) => ctx.objectStore.getBlob(sha),
                exists: (sha) => ctx.objectStore.hasObject(sha)
            };
            let oldTreeSha = null;
            let newTreeSha = null;
            // Resolve commits to tree SHAs
            const resolveCommitToTree = async (commitRef) => {
                // Validate ref
                const validatedRef = validateCommitRef(commitRef);
                // Try as direct SHA
                if (/^[a-f0-9]{40}$/i.test(validatedRef)) {
                    const commit = await ctx.objectStore.getCommit(validatedRef);
                    return commit?.tree || null;
                }
                // Try as branch
                let sha = await ctx.refStore.getRef(`refs/heads/${validatedRef}`);
                if (!sha) {
                    sha = await ctx.refStore.getRef(`refs/tags/${validatedRef}`);
                }
                if (sha) {
                    const commit = await ctx.objectStore.getCommit(sha);
                    return commit?.tree || null;
                }
                return null;
            };
            if (commit1 && commit2) {
                // Compare two commits
                oldTreeSha = await resolveCommitToTree(commit1);
                newTreeSha = await resolveCommitToTree(commit2);
            }
            else if (commit1) {
                // Compare commit to HEAD
                oldTreeSha = await resolveCommitToTree(commit1);
                // Get HEAD tree
                const headRef = await ctx.refStore.getSymbolicRef('HEAD');
                let headSha = null;
                if (headRef) {
                    headSha = await ctx.refStore.getRef(headRef);
                }
                else {
                    headSha = await ctx.refStore.getHead();
                }
                if (headSha) {
                    const headCommit = await ctx.objectStore.getCommit(headSha);
                    newTreeSha = headCommit?.tree || null;
                }
            }
            else if (staged) {
                // Compare HEAD to index (staged changes)
                const headRef = await ctx.refStore.getSymbolicRef('HEAD');
                let headSha = null;
                if (headRef) {
                    headSha = await ctx.refStore.getRef(headRef);
                }
                else {
                    headSha = await ctx.refStore.getHead();
                }
                if (headSha) {
                    const headCommit = await ctx.objectStore.getCommit(headSha);
                    oldTreeSha = headCommit?.tree || null;
                }
                // For staged diff, we would compare against index
                // newTreeSha would be built from index entries
                newTreeSha = null; // Index comparison not fully implemented
            }
            else {
                // Default: compare working tree to index (unstaged changes)
                // This requires working directory support
                return {
                    content: [
                        {
                            type: 'text',
                            text: 'Working tree diff requires workdir context (not yet implemented)',
                        },
                    ],
                };
            }
            if (oldTreeSha === null && newTreeSha === null) {
                return {
                    content: [
                        {
                            type: 'text',
                            text: 'No changes to display',
                        },
                    ],
                };
            }
            // Perform the diff
            const diffResult = await diffTrees(diffStore, oldTreeSha, newTreeSha, {
                recursive: true,
                detectRenames: true
            });
            // Format diff output
            const lines = [];
            for (const entry of diffResult.entries) {
                lines.push(`diff --git a/${entry.oldPath || entry.path} b/${entry.path}`);
                if (entry.status === DiffStatus.ADDED) {
                    lines.push('new file mode ' + entry.newMode);
                }
                else if (entry.status === DiffStatus.DELETED) {
                    lines.push('deleted file mode ' + entry.oldMode);
                }
                else if (entry.status === DiffStatus.RENAMED) {
                    lines.push(`rename from ${entry.oldPath}`);
                    lines.push(`rename to ${entry.path}`);
                    if (entry.similarity !== undefined) {
                        lines.push(`similarity index ${entry.similarity}%`);
                    }
                }
                lines.push(`index ${entry.oldSha?.slice(0, 7) || '0000000'}..${entry.newSha?.slice(0, 7) || '0000000'}`);
                lines.push(`--- ${entry.status === DiffStatus.ADDED ? '/dev/null' : 'a/' + (entry.oldPath || entry.path)}`);
                lines.push(`+++ ${entry.status === DiffStatus.DELETED ? '/dev/null' : 'b/' + entry.path}`);
                lines.push(''); // Placeholder for actual content diff
            }
            // Add stats summary
            lines.push('');
            lines.push(`${diffResult.entries.length} file(s) changed`);
            return {
                content: [
                    {
                        type: 'text',
                        text: lines.join('\n') || 'No changes',
                    },
                ],
            };
        }
        catch (error) {
            return {
                content: [
                    {
                        type: 'text',
                        text: `Error getting diff: ${error instanceof Error ? error.message : String(error)}`,
                    },
                ],
                isError: true,
            };
        }
    },
};
//# sourceMappingURL=git-diff.js.map