/**
 * @fileoverview git_init MCP tool implementation
 * @module mcp/tools/git-init
 */
import { validatePath, validateBranchName, } from './types';
/**
 * git_init tool - Create an empty git repository or reinitialize an existing one
 */
export const gitInitTool = {
    name: 'git_init',
    description: 'Create an empty git repository or reinitialize an existing one',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path where the repository should be initialized',
            },
            bare: {
                type: 'boolean',
                description: 'Create a bare repository',
            },
            initialBranch: {
                type: 'string',
                description: 'Name for the initial branch',
            },
        },
        required: ['path'],
    },
    handler: async (params) => {
        const { path, bare, initialBranch } = params;
        const validatedPath = validatePath(path);
        const args = ['init'];
        if (bare)
            args.push('--bare');
        if (initialBranch)
            args.push(`--initial-branch=${validateBranchName(initialBranch)}`);
        args.push(validatedPath);
        return {
            content: [
                {
                    type: 'text',
                    text: `Executed: git ${args.join(' ')}`,
                },
            ],
        };
    },
};
//# sourceMappingURL=git-init.js.map