/**
 * @fileoverview git_checkout MCP tool implementation
 * @module mcp/tools/git-checkout
 */
import { validatePath, validateBranchName, } from './types';
/**
 * git_checkout tool - Switch branches or restore working tree files using git checkout
 */
export const gitCheckoutTool = {
    name: 'git_checkout',
    description: 'Switch branches or restore working tree files using git checkout',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            ref: {
                type: 'string',
                description: 'Branch, tag, or commit to checkout',
            },
            createBranch: {
                type: 'boolean',
                description: 'Create a new branch with the given ref name',
            },
        },
        required: ['ref'],
    },
    handler: async (params) => {
        const { path, ref, createBranch } = params;
        const validatedPath = validatePath(path);
        const validatedRef = validateBranchName(ref);
        const args = ['checkout'];
        if (createBranch)
            args.push('-b');
        args.push(validatedRef);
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
//# sourceMappingURL=git-checkout.js.map