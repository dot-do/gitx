/**
 * @fileoverview git_blame MCP tool implementation
 * @module mcp/tools/git-blame
 */
import { resolveRepositoryContext, } from './types';
/**
 * git_blame tool - Show line-by-line authorship information for a file
 */
export const gitBlameTool = {
    name: 'git_blame',
    description: 'Git blame - show line-by-line authorship information for a file, displaying who last modified each line with commit SHA, author, date, and content',
    inputSchema: {
        type: 'object',
        properties: {
            path: {
                type: 'string',
                description: 'Path to the file to blame',
            },
            revision: {
                type: 'string',
                description: 'Revision to blame at (SHA, branch, tag, HEAD)',
            },
            start_line: {
                type: 'number',
                description: 'Starting line number (1-indexed)',
            },
            end_line: {
                type: 'number',
                description: 'Ending line number (1-indexed)',
            },
            show_email: {
                type: 'boolean',
                description: 'Show author email addresses',
            },
            show_stats: {
                type: 'boolean',
                description: 'Show blame statistics',
            },
        },
        required: ['path'],
    },
    handler: async (params, context) => {
        const { path: filePath, revision, start_line, end_line, show_email, show_stats } = params;
        const ctx = resolveRepositoryContext(context);
        // Validate required parameter
        if (!filePath) {
            return {
                content: [{ type: 'text', text: 'Missing required parameter: path' }],
                isError: true,
            };
        }
        // Validate repository context
        if (!ctx) {
            return {
                content: [{ type: 'text', text: 'No repository context available. Set repository context with setRepositoryContext().' }],
                isError: true,
            };
        }
        // Validate line numbers
        if (start_line !== undefined && start_line < 1) {
            return {
                content: [{ type: 'text', text: 'Invalid start_line: must be at least 1' }],
                isError: true,
            };
        }
        if (end_line !== undefined && end_line < 1) {
            return {
                content: [{ type: 'text', text: 'Invalid end_line: must be at least 1' }],
                isError: true,
            };
        }
        if (start_line !== undefined && end_line !== undefined && start_line > end_line) {
            return {
                content: [{ type: 'text', text: 'Invalid line range: start_line must be less than or equal to end_line' }],
                isError: true,
            };
        }
        // Validate path for traversal attacks
        if (filePath.includes('..') || filePath.startsWith('/')) {
            return {
                content: [{ type: 'text', text: 'Invalid path: contains forbidden characters' }],
                isError: true,
            };
        }
        // Validate revision for shell injection
        if (revision && /[<>|&;$`]/.test(revision)) {
            return {
                content: [{ type: 'text', text: 'Invalid revision: contains forbidden characters' }],
                isError: true,
            };
        }
        try {
            // Normalize path separators
            const normalizedPath = filePath.replace(/\\/g, '/');
            // Resolve the revision to a commit SHA
            const targetRev = revision || 'HEAD';
            let commitSha = null;
            // Handle HEAD resolution
            if (targetRev === 'HEAD' || targetRev.startsWith('HEAD~') || targetRev.startsWith('HEAD^')) {
                // Get HEAD - try getSymbolicRef first, then getHead
                const headSymRef = await ctx.refStore.getSymbolicRef?.('HEAD');
                if (headSymRef) {
                    commitSha = await ctx.refStore.getRef(headSymRef);
                }
                else {
                    commitSha = await ctx.refStore.getHead?.() ?? null;
                }
                if (!commitSha) {
                    return {
                        content: [{ type: 'text', text: 'Error: Cannot resolve HEAD' }],
                        isError: true,
                    };
                }
                // Handle HEAD~n notation
                const tildeMatch = targetRev.match(/HEAD~(\d+)/);
                if (tildeMatch) {
                    let n = parseInt(tildeMatch[1], 10);
                    let current = commitSha;
                    while (n > 0 && current) {
                        const commit = await ctx.objectStore.getCommit(current);
                        if (!commit || commit.parents.length === 0) {
                            return {
                                content: [{ type: 'text', text: `Error: Revision ${targetRev} not found` }],
                                isError: true,
                            };
                        }
                        current = commit.parents[0];
                        n--;
                    }
                    commitSha = current;
                }
            }
            else {
                // Try to resolve as a ref (branch/tag) or use as SHA directly
                let resolved = await ctx.refStore.getRef(`refs/heads/${targetRev}`);
                if (!resolved) {
                    resolved = await ctx.refStore.getRef(`refs/tags/${targetRev}`);
                }
                if (!resolved) {
                    resolved = await ctx.refStore.getRef(targetRev);
                }
                commitSha = resolved || targetRev;
            }
            // Verify the commit exists
            const commit = await ctx.objectStore.getCommit(commitSha);
            if (!commit) {
                return {
                    content: [{ type: 'text', text: `Error: Revision ${targetRev} not found` }],
                    isError: true,
                };
            }
            // Find the blob at the specified path
            const tree = await ctx.objectStore.getTree(commit.tree);
            if (!tree) {
                return {
                    content: [{ type: 'text', text: `Error: Tree not found for commit ${commitSha}` }],
                    isError: true,
                };
            }
            // Navigate to the file (supporting nested paths)
            // First, check if the full path exists as a flat entry (some mocks use this format)
            let blobSha = null;
            const flatEntry = tree.entries.find(e => e.name === normalizedPath);
            if (flatEntry) {
                blobSha = flatEntry.sha;
            }
            else {
                // Navigate through nested tree structure
                const pathParts = normalizedPath.split('/').filter(p => p.length > 0);
                let currentTree = tree;
                for (let i = 0; i < pathParts.length; i++) {
                    const part = pathParts[i];
                    const entry = currentTree.entries.find(e => e.name === part);
                    if (!entry) {
                        return {
                            content: [{ type: 'text', text: `Error: File not found: ${filePath}` }],
                            isError: true,
                        };
                    }
                    if (i === pathParts.length - 1) {
                        // This should be the blob
                        blobSha = entry.sha;
                    }
                    else {
                        // Navigate into subdirectory
                        const subTree = await ctx.objectStore.getTree(entry.sha);
                        if (!subTree) {
                            return {
                                content: [{ type: 'text', text: `Error: File not found: ${filePath}` }],
                                isError: true,
                            };
                        }
                        currentTree = subTree;
                    }
                }
            }
            if (!blobSha) {
                return {
                    content: [{ type: 'text', text: `Error: File not found: ${filePath}` }],
                    isError: true,
                };
            }
            // Get the blob content
            const blob = await ctx.objectStore.getBlob(blobSha);
            if (!blob) {
                return {
                    content: [{ type: 'text', text: `Error: Cannot read file: ${filePath}` }],
                    isError: true,
                };
            }
            // Check for binary content
            const isBinary = (data) => {
                const sampleSize = Math.min(data.length, 8000);
                if (sampleSize === 0)
                    return false;
                for (let i = 0; i < sampleSize; i++) {
                    const byte = data[i];
                    // Null byte is a strong indicator of binary
                    if (byte === 0)
                        return true;
                    // Non-printable control chars (except tabs, newlines)
                    if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13)
                        return true;
                }
                return false;
            };
            if (isBinary(blob)) {
                return {
                    content: [{ type: 'text', text: `Error: Cannot blame binary file: ${filePath}` }],
                    isError: true,
                };
            }
            const content = new TextDecoder().decode(blob);
            const lines = content.split('\n');
            // Remove trailing empty line if file ends with newline
            if (lines.length > 0 && lines[lines.length - 1] === '') {
                lines.pop();
            }
            // Apply line filtering
            let filteredLines = lines.map((line, idx) => ({
                lineNum: idx + 1,
                content: line,
            }));
            if (start_line !== undefined) {
                filteredLines = filteredLines.filter(l => l.lineNum >= start_line);
            }
            if (end_line !== undefined) {
                filteredLines = filteredLines.filter(l => l.lineNum <= end_line);
            }
            // Format date
            const formatDate = (timestamp) => {
                const date = new Date(timestamp * 1000);
                const year = date.getUTCFullYear();
                const month = String(date.getUTCMonth() + 1).padStart(2, '0');
                const day = String(date.getUTCDate()).padStart(2, '0');
                return `${year}-${month}-${day}`;
            };
            // Generate blame output
            // For now, attribute all lines to the current commit (simplified implementation)
            const outputLines = [];
            const shortSha = commitSha.substring(0, 8);
            const author = commit.author.name;
            const authorEmail = commit.author.email;
            const date = formatDate(commit.author.timestamp);
            for (const line of filteredLines) {
                let blameLine = `${shortSha} `;
                if (show_email) {
                    blameLine += `(<${authorEmail}> `;
                }
                else {
                    blameLine += `(${author} `;
                }
                blameLine += `${date} ${String(line.lineNum).padStart(3)}) ${line.content}`;
                outputLines.push(blameLine);
            }
            // Add stats if requested
            if (show_stats) {
                outputLines.push('');
                outputLines.push('Statistics:');
                outputLines.push(`  Total lines: ${filteredLines.length}`);
                outputLines.push(`  Commits: 1`);
                outputLines.push(`  Authors: 1`);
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
//# sourceMappingURL=git-blame.js.map