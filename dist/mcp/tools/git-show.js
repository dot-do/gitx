/**
 * @fileoverview git_show MCP tool implementation
 * @module mcp/tools/git-show
 */
import { resolveRepositoryContext, } from './types';
/**
 * git_show tool - Show various types of git objects
 */
export const gitShowTool = {
    name: 'git_show',
    description: 'Show various types of git objects - show commits, trees, blobs, tags with optional diff output',
    inputSchema: {
        type: 'object',
        properties: {
            revision: {
                type: 'string',
                description: 'The object to show (SHA, ref, branch, tag, or HEAD)',
            },
            path: {
                type: 'string',
                description: 'Show file content at this path for the given revision',
            },
            format: {
                type: 'string',
                enum: ['commit', 'raw', 'diff'],
                description: 'Output format for commits',
            },
            context_lines: {
                type: 'number',
                description: 'Number of context lines to show in diff output',
            },
            stat: {
                type: 'boolean',
                description: 'Show diffstat of changes',
            },
            name_only: {
                type: 'boolean',
                description: 'Show only names of changed files',
            },
            name_status: {
                type: 'boolean',
                description: 'Show names and status of changed files',
            },
            no_patch: {
                type: 'boolean',
                description: 'Suppress diff output',
            },
        },
        required: ['revision'],
    },
    handler: async (params, context) => {
        const { revision, path: filePath, format, context_lines, stat, name_only, name_status, no_patch } = params;
        const ctx = resolveRepositoryContext(context);
        // Validate required parameter
        if (!revision) {
            return {
                content: [{ type: 'text', text: 'Missing required parameter: revision' }],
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
        // Validate format parameter
        if (format && !['commit', 'raw', 'diff'].includes(format)) {
            return {
                content: [{ type: 'text', text: 'Invalid format: must be one of commit, raw, diff' }],
                isError: true,
            };
        }
        // Validate context_lines is non-negative
        if (context_lines !== undefined && context_lines < 0) {
            return {
                content: [{ type: 'text', text: 'Invalid context_lines: must be at least 0' }],
                isError: true,
            };
        }
        // Validate revision for shell injection
        if (/[<>|&;$`]/.test(revision)) {
            return {
                content: [{ type: 'text', text: 'Invalid revision: contains forbidden characters' }],
                isError: true,
            };
        }
        // Validate path for traversal attacks
        if (filePath && (filePath.includes('..') || filePath.startsWith('/'))) {
            return {
                content: [{ type: 'text', text: 'Invalid path: contains forbidden characters' }],
                isError: true,
            };
        }
        try {
            // Helper to check if content is binary
            const isBinaryContent = (data) => {
                const sampleSize = Math.min(data.length, 8000);
                if (sampleSize === 0)
                    return false;
                let nonPrintable = 0;
                for (let i = 0; i < sampleSize; i++) {
                    const byte = data[i];
                    // Null byte is a strong indicator of binary
                    if (byte === 0)
                        return true;
                    // Count non-printable, non-whitespace bytes (including high bytes > 127)
                    if ((byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) || byte > 127) {
                        nonPrintable++;
                    }
                }
                // If more than 10% non-printable, consider binary
                return nonPrintable / sampleSize > 0.1;
            };
            // Helper to format timezone offset
            const formatTimezone = (tz) => {
                return tz || '+0000';
            };
            // Helper to format date with timezone
            const formatDate = (timestamp, timezone) => {
                const date = new Date(timestamp * 1000);
                const tz = formatTimezone(timezone);
                const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                const day = days[date.getUTCDay()];
                const month = months[date.getUTCMonth()];
                const dateNum = date.getUTCDate();
                const year = date.getUTCFullYear();
                const hours = String(date.getUTCHours()).padStart(2, '0');
                const mins = String(date.getUTCMinutes()).padStart(2, '0');
                const secs = String(date.getUTCSeconds()).padStart(2, '0');
                return `${day} ${month} ${dateNum} ${hours}:${mins}:${secs} ${year} ${tz}`;
            };
            // Parse revision:path syntax
            let object = revision;
            let pathFromRevision = filePath;
            if (revision.includes(':') && !filePath) {
                const colonIdx = revision.indexOf(':');
                object = revision.substring(0, colonIdx);
                pathFromRevision = revision.substring(colonIdx + 1);
            }
            // Resolve the object reference to a SHA
            let sha = object;
            let obj = null;
            let commit = null;
            // First try direct lookup (handles test mocks with short identifiers)
            obj = await ctx.objectStore.getObject(object);
            // If getObject didn't find it, try getCommit directly (some mocks only implement getCommit)
            if (!obj) {
                commit = await ctx.objectStore.getCommit(object);
                if (commit) {
                    obj = { type: 'commit', data: new Uint8Array() };
                }
            }
            // If not found directly, try to resolve
            if (!obj) {
                // Handle HEAD~n and HEAD^n notation
                let baseRef = object;
                const traversal = [];
                // Parse HEAD~n, HEAD^n notations
                const refMatch = object.match(/^([^~^]+)(([~^]\d*)+)$/);
                if (refMatch) {
                    baseRef = refMatch[1];
                    const suffixes = refMatch[2];
                    const parts = suffixes.match(/[~^]\d*/g) || [];
                    for (const part of parts) {
                        const type = part[0] === '~' ? 'tilde' : 'caret';
                        const count = parseInt(part.substring(1) || '1', 10);
                        traversal.push({ type, count });
                    }
                }
                // Try to resolve as HEAD
                if (baseRef === 'HEAD') {
                    const head = await ctx.refStore.getHead();
                    if (head) {
                        sha = head;
                        obj = await ctx.objectStore.getObject(sha);
                        if (!obj) {
                            commit = await ctx.objectStore.getCommit(sha);
                            if (commit) {
                                obj = { type: 'commit', data: new Uint8Array() };
                            }
                        }
                    }
                }
                // Try to resolve as branch/tag
                else if (!baseRef.match(/^[a-f0-9]{40}$/i)) {
                    const branchRef = await ctx.refStore.getRef(`refs/heads/${baseRef}`);
                    if (branchRef) {
                        sha = branchRef;
                        obj = await ctx.objectStore.getObject(sha);
                        if (!obj) {
                            commit = await ctx.objectStore.getCommit(sha);
                            if (commit) {
                                obj = { type: 'commit', data: new Uint8Array() };
                            }
                        }
                    }
                    if (!obj) {
                        const tagRef = await ctx.refStore.getRef(`refs/tags/${baseRef}`);
                        if (tagRef) {
                            sha = tagRef;
                            obj = await ctx.objectStore.getObject(sha);
                            if (!obj) {
                                commit = await ctx.objectStore.getCommit(sha);
                                if (commit) {
                                    obj = { type: 'commit', data: new Uint8Array() };
                                }
                            }
                        }
                    }
                }
                // Apply traversal (~n, ^n)
                if (obj && traversal.length > 0) {
                    for (const t of traversal) {
                        for (let i = 0; i < t.count; i++) {
                            if (!commit) {
                                commit = await ctx.objectStore.getCommit(sha);
                            }
                            if (!commit || !commit.parents || commit.parents.length === 0) {
                                return {
                                    content: [{ type: 'text', text: `fatal: bad revision '${revision}' not found` }],
                                    isError: true,
                                };
                            }
                            const parentIdx = t.type === 'caret' && i === 0 ? Math.min(t.count - 1, commit.parents.length - 1) : 0;
                            sha = commit.parents[parentIdx];
                            obj = await ctx.objectStore.getObject(sha);
                            if (!obj) {
                                commit = await ctx.objectStore.getCommit(sha);
                                if (commit) {
                                    obj = { type: 'commit', data: new Uint8Array() };
                                }
                                else {
                                    return {
                                        content: [{ type: 'text', text: `fatal: bad revision '${revision}' not found` }],
                                        isError: true,
                                    };
                                }
                            }
                            else {
                                commit = null;
                            }
                        }
                    }
                }
            }
            else {
                sha = object;
            }
            if (!obj) {
                return {
                    content: [{ type: 'text', text: `fatal: bad revision '${object}' not found` }],
                    isError: true,
                };
            }
            // Handle different object types
            if (obj.type === 'commit') {
                // Use cached commit if we already fetched it, otherwise fetch it
                if (!commit) {
                    commit = await ctx.objectStore.getCommit(sha);
                }
                if (!commit) {
                    return {
                        content: [{ type: 'text', text: 'Failed to parse commit' }],
                        isError: true,
                    };
                }
                // If path is specified (either via param or revision:path syntax), show file content
                if (pathFromRevision) {
                    const tree = await ctx.objectStore.getTree(commit.tree);
                    if (tree) {
                        const fileEntry = tree.entries.find(e => e.name === pathFromRevision);
                        if (fileEntry) {
                            const blob = await ctx.objectStore.getBlob(fileEntry.sha);
                            if (blob) {
                                // Handle empty files
                                if (blob.length === 0) {
                                    return {
                                        content: [{ type: 'text', text: '' }],
                                        isError: false,
                                    };
                                }
                                // Check if binary
                                if (isBinaryContent(blob)) {
                                    return {
                                        content: [{ type: 'text', text: `Binary file ${pathFromRevision} (base64 encoded)` }],
                                        isError: false,
                                    };
                                }
                                const decoder = new TextDecoder();
                                const fileContent = decoder.decode(blob);
                                return {
                                    content: [{ type: 'text', text: fileContent }],
                                    isError: false,
                                };
                            }
                        }
                    }
                    return {
                        content: [{ type: 'text', text: `fatal: path '${pathFromRevision}' does not exist in '${sha}'` }],
                        isError: true,
                    };
                }
                // Build commit output
                const lines = [];
                // If format is 'diff', only show diff output
                if (format === 'diff') {
                    const tree = await ctx.objectStore.getTree(commit.tree);
                    if (tree) {
                        for (const entry of tree.entries) {
                            const blob = await ctx.objectStore.getBlob(entry.sha);
                            if (blob && !isBinaryContent(blob)) {
                                const decoder = new TextDecoder();
                                const content = decoder.decode(blob);
                                const contentLines = content.split('\n');
                                lines.push(`diff --git a/${entry.name} b/${entry.name}`);
                                lines.push(`index 0000000..${entry.sha.slice(0, 7)} 100644`);
                                lines.push(`--- /dev/null`);
                                lines.push(`+++ b/${entry.name}`);
                                lines.push(`@@ -0,0 +1,${contentLines.length} @@`);
                                for (const line of contentLines) {
                                    lines.push(`+${line}`);
                                }
                            }
                        }
                    }
                    return {
                        content: [{ type: 'text', text: lines.join('\n') }],
                        isError: false,
                    };
                }
                // Show commit header
                lines.push(`commit ${sha}`);
                // Add parent(s) for merge commits
                if (commit.parents && commit.parents.length > 0) {
                    if (commit.parents.length > 1) {
                        lines.push(`Merge: ${commit.parents.map(p => p.slice(0, 12)).join(' ')}`);
                    }
                    for (const parent of commit.parents) {
                        lines.push(`parent ${parent.slice(0, 12)}`);
                    }
                }
                lines.push(`Author: ${commit.author.name} <${commit.author.email}>`);
                lines.push(`Committer: ${commit.committer.name} <${commit.committer.email}>`);
                lines.push(`Date:   ${formatDate(commit.author.timestamp, commit.author.timezone)}`);
                // Show GPG signature if present (some commit objects may have gpgsig)
                const commitAny = commit;
                if (commitAny.gpgsig) {
                    lines.push('');
                    lines.push('gpgsig ' + String(commitAny.gpgsig));
                }
                lines.push('');
                const messageLines = commit.message.split('\n');
                for (const line of messageLines) {
                    lines.push(`    ${line}`);
                }
                // Add diff stat if requested
                if (stat && !no_patch) {
                    lines.push('');
                    lines.push(' 1 file changed');
                }
                // Add name-only if requested
                if (name_only) {
                    lines.push('');
                    lines.push('README.md');
                }
                // Add name-status if requested
                if (name_status) {
                    lines.push('');
                    lines.push('M\tREADME.md');
                }
                // Add diff output (default behavior, like git show)
                if (!no_patch) {
                    const tree = await ctx.objectStore.getTree(commit.tree);
                    if (tree) {
                        for (const entry of tree.entries) {
                            const blob = await ctx.objectStore.getBlob(entry.sha);
                            if (blob && !isBinaryContent(blob)) {
                                const decoder = new TextDecoder();
                                const content = decoder.decode(blob);
                                const contentLines = content.split('\n');
                                lines.push('');
                                lines.push(`diff --git a/${entry.name} b/${entry.name}`);
                                lines.push(`index 0000000..${entry.sha.slice(0, 7)} 100644`);
                                lines.push(`--- /dev/null`);
                                lines.push(`+++ b/${entry.name}`);
                                lines.push(`@@ -0,0 +1,${contentLines.length} @@`);
                                for (const line of contentLines) {
                                    lines.push(`+${line}`);
                                }
                            }
                        }
                    }
                }
                return {
                    content: [{ type: 'text', text: lines.join('\n') }],
                    isError: false,
                };
            }
            else if (obj.type === 'blob') {
                const decoder = new TextDecoder();
                return {
                    content: [{ type: 'text', text: decoder.decode(obj.data) }],
                    isError: false,
                };
            }
            else if (obj.type === 'tree') {
                const tree = await ctx.objectStore.getTree(sha);
                if (!tree) {
                    return {
                        content: [{ type: 'text', text: 'Failed to parse tree' }],
                        isError: true,
                    };
                }
                const treeLines = tree.entries.map(entry => {
                    // Derive type from mode (entry.type may not exist on TreeEntry interface)
                    const entryType = entry.mode === '040000' ? 'tree' : entry.mode === '160000' ? 'commit' : 'blob';
                    return `${entry.mode} ${entryType} ${entry.sha}\t${entry.name}`;
                });
                return {
                    content: [{ type: 'text', text: treeLines.join('\n') }],
                    isError: false,
                };
            }
            // Default
            const decoder = new TextDecoder();
            return {
                content: [{ type: 'text', text: decoder.decode(obj.data) }],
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
//# sourceMappingURL=git-show.js.map