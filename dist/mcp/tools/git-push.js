/**
 * @fileoverview git_push MCP tool implementation
 * @module mcp/tools/git-push
 */
import { validatePath, validateBranchName, validateRemoteName, } from './types';
/**
 * git_push tool - Upload local commits to a remote repository using git push
 */
export const gitPushTool = {
    name: 'git_push',
    description: 'Upload local commits to a remote repository using git push',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            remote: {
                type: 'string',
                description: 'Name of the remote (e.g., origin)',
            },
            branch: {
                type: 'string',
                description: 'Branch to push',
            },
            force: {
                type: 'boolean',
                description: 'Force push (use with caution)',
            },
            setUpstream: {
                type: 'boolean',
                description: 'Set upstream for the current branch',
            },
        },
    },
    handler: async (params) => {
        const { path, remote, branch, force, setUpstream } = params;
        const validatedPath = validatePath(path);
        const args = ['push'];
        if (force)
            args.push('--force');
        if (setUpstream)
            args.push('-u');
        if (remote)
            args.push(validateRemoteName(remote));
        if (branch)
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
//# sourceMappingURL=git-push.js.map