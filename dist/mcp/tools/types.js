/**
 * @fileoverview Shared types and utilities for MCP Git Tools
 *
 * This module contains shared interfaces, types, and utility functions
 * used by individual git tool implementations.
 *
 * @module mcp/tools/types
 */
import { DiffStatus } from '../../ops/tree-diff';
/**
 * @deprecated Global repository context is deprecated.
 * Use the context parameter passed to tool handlers instead.
 * This global state will be removed in a future version.
 */
let globalRepositoryContext = null;
/**
 * Set the global repository context for MCP tools.
 *
 * @deprecated Use MCPAdapter.setRepositoryContext() instead.
 * The global context is only used as a fallback when context is not
 * passed via dependency injection. This function will be removed
 * in a future version.
 *
 * @param ctx - The repository context to set, or null to clear it
 */
export function setRepositoryContext(ctx) {
    globalRepositoryContext = ctx;
}
/**
 * Get the global repository context.
 *
 * @deprecated Use the context parameter passed to tool handlers instead.
 * This function will be removed in a future version.
 *
 * @returns The current repository context, or null if not set
 */
export function getRepositoryContext() {
    return globalRepositoryContext;
}
/**
 * Get the repository context from the tool context or fall back to global.
 *
 * @description
 * This helper function resolves the repository context for tool handlers.
 * It first checks the dependency-injected context parameter, then falls
 * back to the deprecated global context for backward compatibility.
 *
 * @param context - The optional tool context passed to the handler
 * @returns The repository context, or null if not available
 */
export function resolveRepositoryContext(context) {
    // Prefer DI context over global state
    if (context?.repository) {
        return context.repository;
    }
    // Fall back to global for backward compatibility
    return globalRepositoryContext;
}
// ============================================================================
// Validation Utilities
// ============================================================================
/**
 * Validate a path parameter to prevent command injection.
 *
 * @param path - The path to validate
 * @returns The validated path (defaults to '.' if undefined)
 * @throws {Error} If path contains forbidden characters or traversal patterns
 */
export function validatePath(path) {
    if (!path)
        return '.';
    // Reject path traversal attempts
    if (path.includes('..') || path.startsWith('/') || /[<>|&;$`]/.test(path)) {
        throw new Error('Invalid path: contains forbidden characters');
    }
    return path;
}
/**
 * Validate a branch or ref name according to git rules.
 *
 * @param name - The branch/ref name to validate
 * @returns The validated name
 * @throws {Error} If name contains invalid characters
 */
export function validateBranchName(name) {
    // Git branch name rules
    if (!/^[a-zA-Z0-9._\/-]+$/.test(name) || name.includes('..')) {
        throw new Error('Invalid branch name');
    }
    return name;
}
/**
 * Validate a commit reference (hash, branch, tag, HEAD, etc.).
 *
 * @param ref - The commit reference to validate
 * @returns The validated reference
 * @throws {Error} If reference contains invalid characters
 */
export function validateCommitRef(ref) {
    // Allow hex hashes, branch names, tags, HEAD, HEAD~n, HEAD^n, etc.
    if (!/^[a-zA-Z0-9._\/-~^]+$/.test(ref) || ref.includes('..')) {
        throw new Error('Invalid commit reference');
    }
    return ref;
}
/**
 * Validate a URL for git clone operations.
 *
 * @param url - The URL to validate
 * @returns The validated URL
 * @throws {Error} If URL contains shell injection characters
 */
export function validateUrl(url) {
    // Reject shell injection characters in URLs
    if (/[<>|&;$`]/.test(url)) {
        throw new Error('Invalid URL: contains forbidden characters');
    }
    return url;
}
/**
 * Validate a remote name.
 *
 * @param name - The remote name to validate
 * @returns The validated name
 * @throws {Error} If name contains invalid characters
 */
export function validateRemoteName(name) {
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
        throw new Error('Invalid remote name');
    }
    return name;
}
// ============================================================================
// Formatting Utilities
// ============================================================================
/**
 * Convert DiffStatus enum to human-readable text.
 *
 * @param status - The DiffStatus enum value
 * @returns Human-readable status string
 */
export function getStatusText(status) {
    switch (status) {
        case DiffStatus.ADDED:
            return 'new file';
        case DiffStatus.DELETED:
            return 'deleted';
        case DiffStatus.MODIFIED:
            return 'modified';
        case DiffStatus.RENAMED:
            return 'renamed';
        case DiffStatus.COPIED:
            return 'copied';
        case DiffStatus.TYPE_CHANGED:
            return 'typechange';
        case DiffStatus.UNMERGED:
            return 'unmerged';
        default:
            return 'unknown';
    }
}
/**
 * Format a commit for log output.
 *
 * @param sha - The full 40-character commit SHA
 * @param commit - The parsed commit object
 * @param oneline - If true, returns abbreviated single-line format
 * @returns Formatted commit string
 */
export function formatCommit(sha, commit, oneline) {
    if (oneline) {
        const subject = commit.message.split('\n')[0];
        return `${sha.slice(0, 7)} ${subject}`;
    }
    const lines = [];
    lines.push(`commit ${sha}`);
    lines.push(`Author: ${commit.author.name} <${commit.author.email}>`);
    const date = new Date(commit.author.timestamp * 1000);
    lines.push(`Date:   ${date.toUTCString()}`);
    lines.push('');
    // Indent the commit message
    const messageLines = commit.message.split('\n');
    for (const line of messageLines) {
        lines.push(`    ${line}`);
    }
    lines.push('');
    return lines.join('\n');
}
/**
 * Recursively flattens a tree object into a map of file paths to their entries.
 *
 * @param objectStore - Object store for accessing tree objects
 * @param treeSha - SHA of the tree to flatten
 * @param prefix - Path prefix for nested trees (empty for root)
 * @param result - Map to populate with path -> { mode, sha } entries
 */
export async function flattenTree(objectStore, treeSha, prefix, result) {
    const tree = await objectStore.getTree(treeSha);
    if (!tree)
        return;
    for (const entry of tree.entries) {
        const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        // Derive type from mode (040000 = tree/directory)
        const entryType = entry.mode === '040000' ? 'tree' : 'blob';
        if (entryType === 'tree') {
            // Recurse into subdirectory
            await flattenTree(objectStore, entry.sha, fullPath, result);
        }
        else {
            // Add file entry
            result.set(fullPath, { mode: entry.mode, sha: entry.sha });
        }
    }
}
//# sourceMappingURL=types.js.map