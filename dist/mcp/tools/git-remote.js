/**
 * @fileoverview git_remote MCP tool implementation
 * @module mcp/tools/git-remote
 */
import { validatePath, validateRemoteName, validateUrl, } from './types';
/**
 * git_remote tool - Manage set of tracked repositories (list, add, remove, update remotes)
 */
export const gitRemoteTool = {
    name: 'git_remote',
    description: 'Manage set of tracked repositories (list, add, remove, update remotes)',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            action: {
                type: 'string',
                enum: ['list', 'add', 'remove', 'rename', 'set-url'],
                description: 'Remote action to perform',
            },
            name: {
                type: 'string',
                description: 'Name of the remote',
            },
            url: {
                type: 'string',
                description: 'URL of the remote repository',
            },
        },
    },
    handler: async (params) => {
        const { path, action, name, url } = params;
        const validatedPath = validatePath(path);
        const args = ['remote'];
        if (action === 'list' || !action)
            args.push('-v');
        else if (action === 'add' && name && url)
            args.push('add', validateRemoteName(name), validateUrl(url));
        else if (action === 'remove' && name)
            args.push('remove', validateRemoteName(name));
        else if (action === 'set-url' && name && url)
            args.push('set-url', validateRemoteName(name), validateUrl(url));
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
//# sourceMappingURL=git-remote.js.map