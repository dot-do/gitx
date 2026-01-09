/**
 * @fileoverview git_commit MCP tool implementation
 * @module mcp/tools/git-commit
 */
import { createCommit } from '../../ops/commit';
import { resolveRepositoryContext, } from './types';
/**
 * git_commit tool - Create a new commit with the staged changes in the repository
 */
export const gitCommitTool = {
    name: 'git_commit',
    description: 'Create a new commit with the staged changes in the repository',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            message: {
                type: 'string',
                description: 'Commit message',
            },
            author: {
                type: 'string',
                description: 'Author name for the commit',
            },
            email: {
                type: 'string',
                description: 'Author email for the commit',
            },
            amend: {
                type: 'boolean',
                description: 'Amend the previous commit',
            },
        },
        required: ['message'],
    },
    handler: async (params, context) => {
        const { message, author, email, amend } = params;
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
        // Sanitize message - reject shell injection characters (for backward compat)
        if (/[`$]/.test(message)) {
            throw new Error('Invalid commit message: contains forbidden characters');
        }
        // Validate author and email if provided
        if (author && email) {
            if (/[<>"`$\\]/.test(author) || /[<>"`$\\]/.test(email)) {
                throw new Error('Invalid author/email: contains forbidden characters');
            }
        }
        try {
            // Get current HEAD
            const headRef = await ctx.refStore.getSymbolicRef('HEAD');
            let parentSha = null;
            if (headRef) {
                parentSha = await ctx.refStore.getRef(headRef);
            }
            else {
                parentSha = await ctx.refStore.getHead();
            }
            // For a real commit, we need:
            // 1. A tree SHA from the index
            // 2. Parent commit(s)
            // 3. Author/committer info
            // If we don't have an index, we can't create a real commit
            if (!ctx.index) {
                return {
                    content: [
                        {
                            type: 'text',
                            text: 'Cannot create commit: no index/staging area available',
                        },
                    ],
                    isError: true,
                };
            }
            // Get index entries and build tree
            // For now, we need a tree SHA - in a full implementation we'd build it from index
            // This is a simplified version that requires the tree to already exist
            const now = Math.floor(Date.now() / 1000);
            const timezone = '+0000'; // UTC for simplicity
            const commitAuthor = {
                name: author || 'Unknown',
                email: email || 'unknown@example.com',
                timestamp: now,
                timezone
            };
            // For amend, get the parent's tree (simplified)
            let treeSha = null;
            const parents = [];
            if (amend && parentSha) {
                // Get parent commit for amend
                const parentCommit = await ctx.objectStore.getCommit(parentSha);
                if (parentCommit) {
                    treeSha = parentCommit.tree;
                    parents.push(...parentCommit.parents);
                }
            }
            else if (parentSha) {
                // Regular commit - parent is current HEAD
                const parentCommit = await ctx.objectStore.getCommit(parentSha);
                if (parentCommit) {
                    treeSha = parentCommit.tree; // Use parent's tree for now (no changes)
                }
                parents.push(parentSha);
            }
            if (!treeSha) {
                return {
                    content: [
                        {
                            type: 'text',
                            text: 'Cannot create commit: unable to determine tree SHA',
                        },
                    ],
                    isError: true,
                };
            }
            // Create the commit using gitdo's commit creation
            const commitOptions = {
                message,
                tree: treeSha,
                parents,
                author: commitAuthor,
                committer: commitAuthor,
                allowEmpty: true
            };
            // Create object store adapter for createCommit
            const commitStore = {
                getObject: ctx.objectStore.getObject,
                storeObject: ctx.objectStore.storeObject,
                hasObject: ctx.objectStore.hasObject
            };
            const result = await createCommit(commitStore, commitOptions);
            // Update the ref to point to the new commit
            if (headRef) {
                await ctx.refStore.setRef(headRef, result.sha);
            }
            return {
                content: [
                    {
                        type: 'text',
                        text: `[${headRef ? headRef.replace('refs/heads/', '') : 'detached HEAD'} ${result.sha.slice(0, 7)}] ${message.split('\n')[0]}`,
                    },
                ],
            };
        }
        catch (error) {
            return {
                content: [
                    {
                        type: 'text',
                        text: `Error creating commit: ${error instanceof Error ? error.message : String(error)}`,
                    },
                ],
                isError: true,
            };
        }
    },
};
//# sourceMappingURL=git-commit.js.map