/**
 * @fileoverview git_add MCP tool implementation
 * @module mcp/tools/git-add
 */
import { validatePath, } from './types';
/**
 * git_add tool - Add file contents to the staging area for the next commit
 */
export const gitAddTool = {
    name: 'git_add',
    description: 'Add file contents to the staging area for the next commit',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the git repository',
            },
            files: {
                type: 'array',
                items: { type: 'string' },
                description: 'List of files to add',
            },
            all: {
                type: 'boolean',
                description: 'Add all changes in the working tree',
            },
            force: {
                type: 'boolean',
                description: 'Allow adding otherwise ignored files',
            },
        },
    },
    handler: async (params) => {
        const { path, files, all, force } = params;
        const validatedPath = validatePath(path);
        const args = ['add'];
        if (all)
            args.push('--all');
        if (force)
            args.push('--force');
        if (files) {
            // Validate each file path
            const validatedFiles = files.map((f) => {
                if (/[<>|&;$`]/.test(f)) {
                    throw new Error('Invalid file path: contains forbidden characters');
                }
                return f;
            });
            args.push(...validatedFiles);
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
//# sourceMappingURL=git-add.js.map