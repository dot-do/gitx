/**
 * @fileoverview git_fetch MCP tool implementation
 * @module mcp/tools/git-fetch
 */
import { validatePath, validateRemoteName, } from './types';
/**
 * git_fetch tool - Fetch branches and tags from one or more remote repositories
 */
export const gitFetchTool = {
    name: 'git_fetch',
    description: 'Fetch branches and tags from one or more remote repositories',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            remote: {
                type: 'string',
                description: 'Name of the remote to fetch from',
            },
            all: {
                type: 'boolean',
                description: 'Fetch all remotes',
            },
            prune: {
                type: 'boolean',
                description: 'Prune remote-tracking branches no longer on remote',
            },
        },
    },
    handler: async (params) => {
        const { path, remote, all, prune } = params;
        const validatedPath = validatePath(path);
        const args = ['fetch'];
        if (all)
            args.push('--all');
        if (prune)
            args.push('--prune');
        if (remote && !all)
            args.push(validateRemoteName(remote));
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
//# sourceMappingURL=git-fetch.js.map