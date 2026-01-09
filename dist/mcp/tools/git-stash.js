/**
 * @fileoverview git_stash MCP tool implementation
 * @module mcp/tools/git-stash
 */
import { validatePath, } from './types';
/**
 * git_stash tool - Stash the changes in a dirty working directory away
 */
export const gitStashTool = {
    name: 'git_stash',
    description: 'Stash the changes in a dirty working directory away',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            action: {
                type: 'string',
                enum: ['push', 'pop', 'list', 'drop', 'apply', 'clear'],
                description: 'Stash action to perform',
            },
            message: {
                type: 'string',
                description: 'Message for the stash entry',
            },
        },
    },
    handler: async (params) => {
        const { path, action, message } = params;
        const validatedPath = validatePath(path);
        const args = ['stash'];
        if (action)
            args.push(action);
        if (message && action === 'push') {
            // Validate stash message for shell injection
            if (/[`$]/.test(message)) {
                throw new Error('Invalid stash message: contains forbidden characters');
            }
            args.push('-m', message);
        }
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
//# sourceMappingURL=git-stash.js.map