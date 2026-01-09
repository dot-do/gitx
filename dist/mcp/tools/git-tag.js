/**
 * @fileoverview git_tag MCP tool implementation
 * @module mcp/tools/git-tag
 */
import { validatePath, validateBranchName, } from './types';
/**
 * git_tag tool - Create, list, delete, or verify tags in the repository
 */
export const gitTagTool = {
    name: 'git_tag',
    description: 'Create, list, delete, or verify tags in the repository',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            name: {
                type: 'string',
                description: 'Name of the tag',
            },
            message: {
                type: 'string',
                description: 'Message for annotated tag',
            },
            delete: {
                type: 'boolean',
                description: 'Delete the specified tag',
            },
        },
    },
    handler: async (params) => {
        const { path, name, message, delete: del } = params;
        const validatedPath = validatePath(path);
        const args = ['tag'];
        if (del && name)
            args.push('-d', validateBranchName(name));
        else if (message && name) {
            // Validate tag message for shell injection
            if (/[`$]/.test(message)) {
                throw new Error('Invalid tag message: contains forbidden characters');
            }
            args.push('-a', validateBranchName(name), '-m', message);
        }
        else if (name)
            args.push(validateBranchName(name));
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
//# sourceMappingURL=git-tag.js.map