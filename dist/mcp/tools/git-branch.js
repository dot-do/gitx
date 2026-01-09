/**
 * @fileoverview git_branch MCP tool implementation
 * @module mcp/tools/git-branch
 */
import { listBranches, createBranch, deleteBranch, } from '../../ops/branch';
import { resolveRepositoryContext, validateBranchName, } from './types';
/**
 * git_branch tool - List, create, or delete branches in the repository
 */
export const gitBranchTool = {
    name: 'git_branch',
    description: 'List, create, or delete branches in the repository',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            list: {
                type: 'boolean',
                description: 'List branches',
            },
            name: {
                type: 'string',
                description: 'Name of the branch to create or delete',
            },
            delete: {
                type: 'boolean',
                description: 'Delete the specified branch',
            },
            all: {
                type: 'boolean',
                description: 'List all branches including remote branches',
            },
        },
    },
    handler: async (params, context) => {
        const { list, name, delete: del, all } = params;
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
            // List branches
            if (list || (!name && !del)) {
                const branches = await listBranches(ctx.refStore, {
                    all: all || false,
                    remote: false
                });
                if (branches.length === 0) {
                    return {
                        content: [
                            {
                                type: 'text',
                                text: 'No branches found',
                            },
                        ],
                    };
                }
                const lines = [];
                for (const branch of branches) {
                    const prefix = branch.current ? '* ' : '  ';
                    lines.push(`${prefix}${branch.name}`);
                }
                return {
                    content: [
                        {
                            type: 'text',
                            text: lines.join('\n'),
                        },
                    ],
                };
            }
            // Delete branch
            if (del && name) {
                const validatedName = validateBranchName(name);
                const result = await deleteBranch(ctx.refStore, { name: validatedName });
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Deleted branch ${validatedName} (was ${result.sha.slice(0, 7)}).`,
                        },
                    ],
                };
            }
            // Create branch
            if (name) {
                const validatedName = validateBranchName(name);
                const result = await createBranch(ctx.refStore, { name: validatedName });
                return {
                    content: [
                        {
                            type: 'text',
                            text: result.created
                                ? `Created branch '${validatedName}' at ${result.sha.slice(0, 7)}`
                                : `Branch '${validatedName}' already exists at ${result.sha.slice(0, 7)}`,
                        },
                    ],
                };
            }
            return {
                content: [
                    {
                        type: 'text',
                        text: 'No branch operation specified',
                    },
                ],
            };
        }
        catch (error) {
            return {
                content: [
                    {
                        type: 'text',
                        text: `Error: ${error instanceof Error ? error.message : String(error)}`,
                    },
                ],
                isError: true,
            };
        }
    },
};
//# sourceMappingURL=git-branch.js.map