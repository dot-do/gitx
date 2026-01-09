/**
 * @fileoverview git_ls_tree MCP tool implementation
 * @module mcp/tools/git-ls-tree
 */
import { resolveRepositoryContext, } from './types';
/**
 * git_ls_tree tool - List the contents of a tree object (git ls-tree)
 */
export const gitLsTreeTool = {
    name: 'git_ls_tree',
    description: 'List the contents of a tree object (git ls-tree)',
    inputSchema: {
        type: 'object',
        properties: {
            tree_ish: {
                type: 'string',
                description: 'Tree-ish (SHA, ref, or commit) to list',
            },
            path: {
                type: 'string',
                description: 'Path within the tree to list (optional)',
            },
            recursive: {
                type: 'boolean',
                description: 'Recurse into sub-trees',
            },
            show_trees: {
                type: 'boolean',
                description: 'Show only tree entries (like -d flag)',
            },
            show_size: {
                type: 'boolean',
                description: 'Show object size',
            },
            name_only: {
                type: 'boolean',
                description: 'Only show file names',
            },
            abbrev: {
                type: 'number',
                description: 'Abbreviate SHA to this length',
            },
            full_tree: {
                type: 'boolean',
                description: 'Show full path prefix for all files',
            },
        },
        required: ['tree_ish'],
    },
    handler: async (params, context) => {
        const { tree_ish, path, recursive, show_trees, show_size, name_only, abbrev } = params;
        const ctx = resolveRepositoryContext(context);
        if (!tree_ish) {
            return {
                content: [{ type: 'text', text: 'Missing required parameter: tree_ish' }],
                isError: true,
            };
        }
        if (!ctx) {
            return {
                content: [{ type: 'text', text: 'No repository context available. Set repository context with setRepositoryContext().' }],
                isError: true,
            };
        }
        // Validate tree_ish for shell injection
        if (/[;`$|&<>(){}[\]!'"\\]/.test(tree_ish)) {
            return {
                content: [{ type: 'text', text: 'Invalid tree-ish: forbidden characters detected' }],
                isError: true,
            };
        }
        // Validate path for path traversal and shell injection
        if (path) {
            if (path.includes('..') || /[;`$|&<>(){}[\]!'"\\]/.test(path)) {
                return {
                    content: [{ type: 'text', text: 'Invalid path: forbidden characters or path traversal detected' }],
                    isError: true,
                };
            }
        }
        try {
            // Resolve tree-ish to a tree SHA
            let treeSha = null;
            // First try direct lookup (handles test mocks with short identifiers)
            const directObj = await ctx.objectStore.getObject(tree_ish);
            if (directObj?.type === 'tree') {
                treeSha = tree_ish;
            }
            else if (directObj?.type === 'commit') {
                const commit = await ctx.objectStore.getCommit(tree_ish);
                if (commit)
                    treeSha = commit.tree;
            }
            // If not found, try resolving
            if (!treeSha) {
                // Try as direct SHA
                if (tree_ish.match(/^[a-f0-9]{40}$/i)) {
                    const obj = await ctx.objectStore.getObject(tree_ish);
                    if (obj?.type === 'tree') {
                        treeSha = tree_ish;
                    }
                    else if (obj?.type === 'commit') {
                        const commit = await ctx.objectStore.getCommit(tree_ish);
                        if (commit)
                            treeSha = commit.tree;
                    }
                }
                else if (tree_ish === 'HEAD') {
                    const head = await ctx.refStore.getHead();
                    if (head) {
                        const commit = await ctx.objectStore.getCommit(head);
                        if (commit)
                            treeSha = commit.tree;
                    }
                }
                else {
                    // Try as ref
                    const ref = await ctx.refStore.getRef(`refs/heads/${tree_ish}`)
                        || await ctx.refStore.getRef(`refs/tags/${tree_ish}`);
                    if (ref) {
                        const commit = await ctx.objectStore.getCommit(ref);
                        if (commit)
                            treeSha = commit.tree;
                    }
                }
            }
            if (!treeSha) {
                return {
                    content: [{ type: 'text', text: `Not found: invalid ref or object name ${tree_ish}` }],
                    isError: true,
                };
            }
            // Navigate to path if specified
            let currentTreeSha = treeSha;
            let pathPrefix = '';
            if (path) {
                const cleanPath = path.replace(/\/$/, ''); // Remove trailing slash
                const pathParts = cleanPath.split('/');
                for (let i = 0; i < pathParts.length; i++) {
                    const part = pathParts[i];
                    const currentTree = await ctx.objectStore.getTree(currentTreeSha);
                    if (!currentTree || !currentTree.entries) {
                        return {
                            content: [{ type: 'text', text: `Path not found: ${cleanPath} does not exist in tree` }],
                            isError: true,
                        };
                    }
                    const entry = currentTree.entries.find(e => e.name === part);
                    if (!entry) {
                        return {
                            content: [{ type: 'text', text: `Path not found: ${cleanPath} does not exist in tree` }],
                            isError: true,
                        };
                    }
                    // Check if this is the last part
                    if (i === pathParts.length - 1) {
                        const entryType = entry.mode === '040000' ? 'tree' : entry.mode === '160000' ? 'commit' : 'blob';
                        if (entryType === 'tree') {
                            // Navigate into the directory
                            currentTreeSha = entry.sha;
                            pathPrefix = cleanPath;
                        }
                        else {
                            // It's a file - just return this entry
                            const displaySha = abbrev ? entry.sha.slice(0, abbrev) : entry.sha;
                            let line;
                            if (name_only) {
                                line = entry.name;
                            }
                            else if (show_size) {
                                let size = '-';
                                if (entryType === 'blob') {
                                    const blob = await ctx.objectStore.getBlob(entry.sha);
                                    if (blob)
                                        size = String(blob.length);
                                }
                                line = `${entry.mode} ${entryType} ${displaySha} ${size}\t${entry.name}`;
                            }
                            else {
                                line = `${entry.mode} ${entryType} ${displaySha}\t${entry.name}`;
                            }
                            return {
                                content: [{ type: 'text', text: line }],
                                isError: false,
                            };
                        }
                    }
                    else {
                        // Navigate into subdirectory
                        const entryType = entry.mode === '040000' ? 'tree' : 'blob';
                        if (entryType !== 'tree') {
                            return {
                                content: [{ type: 'text', text: `Path not found: ${cleanPath} does not exist in tree` }],
                                isError: true,
                            };
                        }
                        currentTreeSha = entry.sha;
                    }
                }
            }
            // Get tree object
            const tree = await ctx.objectStore.getTree(currentTreeSha);
            if (!tree) {
                return {
                    content: [{ type: 'text', text: `fatal: not a tree object` }],
                    isError: true,
                };
            }
            // Format tree entries
            const formatEntry = async (entry, prefix = '') => {
                const lines = [];
                const entryType = entry.type || (entry.mode === '040000' ? 'tree' : entry.mode === '120000' ? 'blob' : entry.mode === '160000' ? 'commit' : 'blob');
                const entryPath = prefix ? `${prefix}/${entry.name}` : entry.name;
                const displaySha = abbrev ? entry.sha.slice(0, abbrev) : entry.sha;
                // Determine if we should output this entry
                let shouldOutput = true;
                if (show_trees) {
                    // Only show tree entries when show_trees is true
                    shouldOutput = entryType === 'tree';
                }
                else if (recursive && entryType === 'tree') {
                    // In recursive mode without show_trees, don't output tree entries
                    shouldOutput = false;
                }
                if (shouldOutput) {
                    if (name_only) {
                        lines.push(entryPath);
                    }
                    else if (show_size) {
                        // Size format includes size
                        let size = '-';
                        if (entryType === 'blob') {
                            const blob = await ctx.objectStore.getBlob(entry.sha);
                            if (blob)
                                size = String(blob.length);
                        }
                        lines.push(`${entry.mode} ${entryType} ${displaySha} ${size}\t${entryPath}`);
                    }
                    else {
                        lines.push(`${entry.mode} ${entryType} ${displaySha}\t${entryPath}`);
                    }
                }
                // Recurse into subtrees if requested (and not a commit/submodule)
                if (recursive && entryType === 'tree') {
                    const subtree = await ctx.objectStore.getTree(entry.sha);
                    if (subtree && subtree.entries) {
                        // Sort entries using default string comparison (ASCII order)
                        const sortedEntries = subtree.entries.slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
                        for (const subentry of sortedEntries) {
                            const sublines = await formatEntry(subentry, entryPath);
                            lines.push(...sublines);
                        }
                    }
                }
                return lines;
            };
            // Get sorted entries using default string comparison (ASCII order)
            const entries = (tree.entries || []).slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
            const outputLines = [];
            for (const entry of entries) {
                const prefix = recursive && pathPrefix ? pathPrefix : '';
                const lines = await formatEntry(entry, prefix);
                outputLines.push(...lines);
            }
            return {
                content: [{ type: 'text', text: outputLines.join('\n') }],
                isError: false,
            };
        }
        catch (error) {
            return {
                content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
                isError: true,
            };
        }
    },
};
//# sourceMappingURL=git-ls-tree.js.map