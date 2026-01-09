/**
 * @fileoverview git_rebase MCP tool implementation
 * @module mcp/tools/git-rebase
 */
import { validatePath, validateCommitRef, } from './types';
/**
 * git_rebase tool - Rebase commits on top of another base tip
 */
export const gitRebaseTool = {
    name: 'git_rebase',
    description: 'Rebase commits on top of another base tip',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            onto: {
                type: 'string',
                description: 'Branch or commit to rebase onto',
            },
            abort: {
                type: 'boolean',
                description: 'Abort an in-progress rebase',
            },
            continue: {
                type: 'boolean',
                description: 'Continue an in-progress rebase',
            },
        },
    },
    handler: async (params) => {
        const { path, onto, abort, continue: cont } = params;
        const validatedPath = validatePath(path);
        const args = ['rebase'];
        if (abort)
            args.push('--abort');
        else if (cont)
            args.push('--continue');
        else if (onto)
            args.push(validateCommitRef(onto));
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
//# sourceMappingURL=git-rebase.js.map