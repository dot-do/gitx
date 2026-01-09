/**
 * @fileoverview git_log MCP tool implementation
 * @module mcp/tools/git-log
 */
import { walkCommits } from '../../ops/commit-traversal';
import { resolveRepositoryContext, validateCommitRef, formatCommit, } from './types';
/**
 * git_log tool - Show the commit log history for a git repository
 */
export const gitLogTool = {
    name: 'git_log',
    description: 'Show the commit log history for a git repository',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            maxCount: {
                type: 'number',
                description: 'Maximum number of commits to show',
                minimum: 1,
            },
            oneline: {
                type: 'boolean',
                description: 'Show each commit on a single line',
            },
            ref: {
                type: 'string',
                description: 'Branch, tag, or commit reference to show log for',
            },
        },
    },
    handler: async (params, context) => {
        const { maxCount, oneline, ref } = params;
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
            // Resolve starting commit
            let startSha = null;
            if (ref) {
                // Validate and resolve ref
                const validatedRef = validateCommitRef(ref);
                // Try as branch first
                startSha = await ctx.refStore.getRef(`refs/heads/${validatedRef}`);
                // Try as direct SHA if not found
                if (!startSha && /^[a-f0-9]{40}$/i.test(validatedRef)) {
                    startSha = validatedRef;
                }
                // Try as tag
                if (!startSha) {
                    startSha = await ctx.refStore.getRef(`refs/tags/${validatedRef}`);
                }
            }
            else {
                // Use HEAD
                const headRef = await ctx.refStore.getSymbolicRef('HEAD');
                if (headRef) {
                    startSha = await ctx.refStore.getRef(headRef);
                }
                else {
                    startSha = await ctx.refStore.getHead();
                }
            }
            if (!startSha) {
                return {
                    content: [
                        {
                            type: 'text',
                            text: ref ? `fatal: bad revision '${ref}'` : 'fatal: HEAD not found',
                        },
                    ],
                    isError: true,
                };
            }
            // Create commit provider adapter
            const commitProvider = {
                getCommit: async (sha) => ctx.objectStore.getCommit(sha)
            };
            // Walk commits
            const traversalOptions = {
                maxCount: maxCount,
                sort: 'date'
            };
            const commits = [];
            for await (const traversalCommit of walkCommits(commitProvider, startSha, traversalOptions)) {
                commits.push(formatCommit(traversalCommit.sha, traversalCommit.commit, oneline || false));
            }
            const output = commits.join(oneline ? '\n' : '');
            return {
                content: [
                    {
                        type: 'text',
                        text: output || 'No commits found',
                    },
                ],
            };
        }
        catch (error) {
            return {
                content: [
                    {
                        type: 'text',
                        text: `Error getting log: ${error instanceof Error ? error.message : String(error)}`,
                    },
                ],
                isError: true,
            };
        }
    },
};
//# sourceMappingURL=git-log.js.map