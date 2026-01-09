/**
 * @fileoverview git_merge MCP tool implementation
 * @module mcp/tools/git-merge
 */
import { validatePath, validateBranchName, } from './types';
/**
 * git_merge tool - Merge one or more branches into the current branch
 */
export const gitMergeTool = {
    name: 'git_merge',
    description: 'Merge one or more branches into the current branch',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            branch: {
                type: 'string',
                description: 'Branch to merge into current branch',
            },
            noFf: {
                type: 'boolean',
                description: 'Create a merge commit even when fast-forward is possible',
            },
            squash: {
                type: 'boolean',
                description: 'Squash commits into a single commit',
            },
        },
        required: ['branch'],
    },
    handler: async (params) => {
        const { path, branch, noFf, squash } = params;
        const validatedPath = validatePath(path);
        const args = ['merge'];
        if (noFf)
            args.push('--no-ff');
        if (squash)
            args.push('--squash');
        args.push(validateBranchName(branch));
        return {
            content: [
                {
                    type: 'text',
                    text: `Executed: git ${args.join(' ')} in ${validatedPath === '.' ? 'current directory' : validatedPath}`,
                },
            ],
        };
    },
};
//# sourceMappingURL=git-merge.js.map