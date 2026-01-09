/**
 * @fileoverview Tree Diff Operations
 *
 * This module provides functionality for comparing Git trees and detecting
 * changes between them, including added, deleted, modified, renamed, and
 * copied files.
 *
 * ## Features
 *
 * - Compare two tree objects to detect changes
 * - Detect file additions, deletions, modifications
 * - Rename detection based on content similarity
 * - Copy detection
 * - Binary file detection
 * - Path filtering with glob patterns
 * - Type change detection (file to symlink, etc.)
 *
 * ## Usage Example
 *
 * ```typescript
 * import { diffTrees, DiffStatus } from './ops/tree-diff'
 *
 * // Compare two trees
 * const result = await diffTrees(store, oldTreeSha, newTreeSha, {
 *   detectRenames: true,
 *   similarityThreshold: 50
 * })
 *
 * // Process changes
 * for (const entry of result.entries) {
 *   switch (entry.status) {
 *     case DiffStatus.ADDED:
 *       console.log(`+ ${entry.path}`)
 *       break
 *     case DiffStatus.DELETED:
 *       console.log(`- ${entry.path}`)
 *       break
 *     case DiffStatus.MODIFIED:
 *       console.log(`M ${entry.path}`)
 *       break
 *     case DiffStatus.RENAMED:
 *       console.log(`R ${entry.oldPath} -> ${entry.path}`)
 *       break
 *   }
 * }
 *
 * console.log(`Stats: ${result.stats.added} added, ${result.stats.deleted} deleted`)
 * ```
 *
 * @module ops/tree-diff
 */
import { computeSimilarity, SimilarityAlgorithm } from '../core/similarity';
/**
 * Status of a file in a diff.
 *
 * These status codes match Git's diff status output.
 *
 * @enum {string}
 */
export var DiffStatus;
(function (DiffStatus) {
    /** File was added */
    DiffStatus["ADDED"] = "A";
    /** File was deleted */
    DiffStatus["DELETED"] = "D";
    /** File was modified */
    DiffStatus["MODIFIED"] = "M";
    /** File was renamed */
    DiffStatus["RENAMED"] = "R";
    /** File was copied */
    DiffStatus["COPIED"] = "C";
    /** File type changed (e.g., file to symlink) */
    DiffStatus["TYPE_CHANGED"] = "T";
    /** Unmerged (conflict) */
    DiffStatus["UNMERGED"] = "U";
})(DiffStatus || (DiffStatus = {}));
/**
 * File mode constants for Git objects
 */
export var FileMode;
(function (FileMode) {
    /** Regular file (not executable) */
    FileMode["REGULAR"] = "100644";
    /** Executable file */
    FileMode["EXECUTABLE"] = "100755";
    /** Symbolic link */
    FileMode["SYMLINK"] = "120000";
    /** Git submodule (gitlink) */
    FileMode["GITLINK"] = "160000";
    /** Directory (tree) */
    FileMode["TREE"] = "040000";
})(FileMode || (FileMode = {}));
/**
 * Check if a file appears to be binary based on its content
 *
 * A file is considered binary if it contains null bytes in the first
 * 8000 bytes (similar to Git's heuristic).
 *
 * @param content - File content to check
 * @returns true if the file appears to be binary
 */
export function isBinaryContent(content) {
    // Check first 8000 bytes for null bytes
    const checkLength = Math.min(content.length, 8000);
    for (let i = 0; i < checkLength; i++) {
        if (content[i] === 0x00) {
            return true;
        }
    }
    return false;
}
/**
 * Calculate similarity between two blobs for rename/copy detection
 *
 * Uses configurable algorithms for accurate content-based similarity detection.
 * Supports multiple algorithms:
 * - 'hash': Fast hash-based fingerprinting (best for large files)
 * - 'line': Line-by-line LCS comparison (most accurate for code)
 * - 'chunk': Content-defined chunking (good balance)
 * - 'auto': Automatically selects based on content size
 *
 * @param store - Object store for retrieving blob contents
 * @param oldSha - SHA of the old blob
 * @param newSha - SHA of the new blob
 * @param options - Similarity computation options
 * @returns Promise resolving to similarity percentage (0-100)
 *
 * @example
 * // Basic usage
 * const similarity = await calculateSimilarity(store, oldSha, newSha)
 *
 * @example
 * // With specific algorithm
 * const similarity = await calculateSimilarity(store, oldSha, newSha, {
 *   algorithm: 'line',
 *   ignoreWhitespace: true
 * })
 */
export async function calculateSimilarity(store, oldSha, newSha, options = {}) {
    // If same SHA, 100% similar
    if (oldSha === newSha) {
        return 100;
    }
    const [oldBlob, newBlob] = await Promise.all([
        store.getBlob(oldSha),
        store.getBlob(newSha)
    ]);
    if (!oldBlob || !newBlob) {
        return 0;
    }
    // Map algorithm option to SimilarityAlgorithm enum
    let algorithm;
    switch (options.algorithm) {
        case 'hash':
            algorithm = SimilarityAlgorithm.HASH_BASED;
            break;
        case 'line':
            algorithm = SimilarityAlgorithm.LINE_BASED;
            break;
        case 'chunk':
            algorithm = SimilarityAlgorithm.CHUNK_BASED;
            break;
        case 'auto':
        default:
            algorithm = SimilarityAlgorithm.AUTO;
    }
    // Use the improved similarity algorithm
    const result = await computeSimilarity(oldBlob, newBlob, {
        algorithm,
        ignoreWhitespace: options.ignoreWhitespace,
        maxContentSize: options.maxContentSize
    });
    return result.similarity;
}
/**
 * Parse a file mode string and determine its type
 *
 * @param mode - File mode string (e.g., '100644', '040000')
 * @returns Object with mode information
 */
export function parseMode(mode) {
    return {
        isFile: mode === FileMode.REGULAR || mode === FileMode.EXECUTABLE,
        isDirectory: mode === FileMode.TREE,
        isSymlink: mode === FileMode.SYMLINK,
        isSubmodule: mode === FileMode.GITLINK,
        isExecutable: mode === FileMode.EXECUTABLE
    };
}
/**
 * Check if a mode change represents a significant type change
 *
 * @param oldMode - Old file mode
 * @param newMode - New file mode
 * @returns true if the mode change is significant (e.g., file to symlink)
 */
export function isModeChangeSignificant(oldMode, newMode) {
    if (oldMode === newMode) {
        return false;
    }
    const oldParsed = parseMode(oldMode);
    const newParsed = parseMode(newMode);
    // Type changes are significant (file to symlink, file to submodule, etc.)
    if (oldParsed.isFile && newParsed.isSymlink)
        return true;
    if (oldParsed.isFile && newParsed.isSubmodule)
        return true;
    if (oldParsed.isSymlink && newParsed.isFile)
        return true;
    if (oldParsed.isSymlink && newParsed.isSubmodule)
        return true;
    if (oldParsed.isSubmodule && newParsed.isFile)
        return true;
    if (oldParsed.isSubmodule && newParsed.isSymlink)
        return true;
    // Regular to executable is not significant
    return false;
}
/**
 * Simple glob pattern matching
 */
function matchGlob(pattern, path) {
    // Convert glob pattern to regex
    const regexPattern = pattern
        .replace(/\./g, '\\.')
        .replace(/\*\*/g, '<<<DOUBLESTAR>>>')
        .replace(/\*/g, '[^/]*')
        .replace(/<<<DOUBLESTAR>>>/g, '.*')
        .replace(/\?/g, '.');
    const regex = new RegExp(`^${regexPattern}$`);
    return regex.test(path);
}
/**
 * Filter diff entries by pathspecs
 *
 * @param entries - Diff entries to filter
 * @param pathspecs - Glob patterns to include
 * @param excludePaths - Paths to exclude
 * @returns Filtered entries
 */
export function filterByPathspecs(entries, pathspecs, excludePaths) {
    if (!pathspecs && !excludePaths) {
        return entries;
    }
    return entries.filter(entry => {
        // Check exclude paths first
        if (excludePaths) {
            for (const pattern of excludePaths) {
                if (matchGlob(pattern, entry.path)) {
                    return false;
                }
            }
        }
        // If no include pathspecs, include everything not excluded
        if (!pathspecs || pathspecs.length === 0) {
            return true;
        }
        // Check if path matches any include pattern
        for (const pattern of pathspecs) {
            if (matchGlob(pattern, entry.path)) {
                return true;
            }
        }
        return false;
    });
}
/**
 * Recursively walk a tree and collect all entries with full paths
 *
 * @param store - Object store for retrieving tree contents
 * @param treeSha - SHA of the tree to walk
 * @param prefix - Path prefix for entries
 * @returns Promise resolving to flat list of entries with full paths
 */
export async function walkTree(store, treeSha, prefix) {
    const tree = await store.getTree(treeSha);
    if (!tree) {
        return [];
    }
    const results = [];
    for (const entry of tree.entries) {
        const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.mode === FileMode.TREE) {
            // Recurse into subdirectory
            const subEntries = await walkTree(store, entry.sha, fullPath);
            results.push(...subEntries);
        }
        else {
            results.push({ ...entry, fullPath });
        }
    }
    return results;
}
/**
 * Helper to get type category for mode comparison
 */
function getModeType(mode) {
    if (mode === FileMode.REGULAR || mode === FileMode.EXECUTABLE) {
        return 'file';
    }
    if (mode === FileMode.SYMLINK) {
        return 'symlink';
    }
    if (mode === FileMode.GITLINK) {
        return 'submodule';
    }
    if (mode === FileMode.TREE) {
        return 'tree';
    }
    return 'unknown';
}
/**
 * Compare two trees and return the differences
 *
 * @param store - Object store for retrieving tree contents
 * @param oldTreeSha - SHA of the old tree (null for initial commit comparison)
 * @param newTreeSha - SHA of the new tree (null to compare against empty)
 * @param options - Diff options
 * @returns Promise resolving to diff result
 */
export async function diffTrees(store, oldTreeSha, newTreeSha, options = {}) {
    const { detectRenames: enableRenames = false, detectCopies: enableCopies = false, similarityThreshold = 50, pathspecs, excludePaths, detectBinary = false, recursive = true } = options;
    // Handle null on both sides
    if (oldTreeSha === null && newTreeSha === null) {
        return {
            entries: [],
            stats: { added: 0, deleted: 0, modified: 0, renamed: 0, copied: 0 }
        };
    }
    // Get old tree entries
    const oldEntries = new Map();
    if (oldTreeSha !== null) {
        const oldTree = await store.getTree(oldTreeSha);
        if (!oldTree) {
            throw new Error(`Tree not found: ${oldTreeSha}`);
        }
        if (recursive) {
            const entries = await walkTree(store, oldTreeSha);
            for (const entry of entries) {
                oldEntries.set(entry.fullPath, entry);
            }
        }
        else {
            for (const entry of oldTree.entries) {
                oldEntries.set(entry.name, { ...entry, fullPath: entry.name });
            }
        }
    }
    // Get new tree entries
    const newEntries = new Map();
    if (newTreeSha !== null) {
        const newTree = await store.getTree(newTreeSha);
        if (!newTree) {
            throw new Error(`Tree not found: ${newTreeSha}`);
        }
        if (recursive) {
            const entries = await walkTree(store, newTreeSha);
            for (const entry of entries) {
                newEntries.set(entry.fullPath, entry);
            }
        }
        else {
            for (const entry of newTree.entries) {
                newEntries.set(entry.name, { ...entry, fullPath: entry.name });
            }
        }
    }
    const diffEntries = [];
    // Find deleted and modified files
    for (const [path, oldEntry] of oldEntries) {
        const newEntry = newEntries.get(path);
        if (!newEntry) {
            // File was deleted
            diffEntries.push({
                path,
                status: DiffStatus.DELETED,
                oldMode: oldEntry.mode,
                newMode: null,
                oldSha: oldEntry.sha,
                newSha: null
            });
        }
        else if (oldEntry.sha !== newEntry.sha || oldEntry.mode !== newEntry.mode) {
            // File was modified or type changed
            const oldType = getModeType(oldEntry.mode);
            const newType = getModeType(newEntry.mode);
            if (oldType !== newType) {
                // Type changed (e.g., file to symlink)
                diffEntries.push({
                    path,
                    status: DiffStatus.TYPE_CHANGED,
                    oldMode: oldEntry.mode,
                    newMode: newEntry.mode,
                    oldSha: oldEntry.sha,
                    newSha: newEntry.sha
                });
            }
            else {
                // Content or mode modified
                diffEntries.push({
                    path,
                    status: DiffStatus.MODIFIED,
                    oldMode: oldEntry.mode,
                    newMode: newEntry.mode,
                    oldSha: oldEntry.sha,
                    newSha: newEntry.sha
                });
            }
        }
    }
    // Find added files
    for (const [path, newEntry] of newEntries) {
        if (!oldEntries.has(path)) {
            diffEntries.push({
                path,
                status: DiffStatus.ADDED,
                oldMode: null,
                newMode: newEntry.mode,
                oldSha: null,
                newSha: newEntry.sha
            });
        }
    }
    // Detect binary files if enabled
    if (detectBinary) {
        for (const entry of diffEntries) {
            const sha = entry.newSha || entry.oldSha;
            if (sha) {
                const blob = await store.getBlob(sha);
                if (blob) {
                    entry.isBinary = isBinaryContent(blob);
                }
            }
        }
    }
    // Detect renames if enabled
    let finalEntries = diffEntries;
    if (enableRenames) {
        finalEntries = await detectRenames(store, finalEntries, { similarityThreshold });
    }
    // Detect copies if enabled
    if (enableCopies) {
        // Build map of existing paths from old tree
        const existingPaths = new Map();
        for (const [path, entry] of oldEntries) {
            existingPaths.set(path, entry.sha);
        }
        finalEntries = await detectCopies(store, finalEntries, existingPaths, { similarityThreshold });
    }
    // Apply path filters
    if (pathspecs || excludePaths) {
        finalEntries = filterByPathspecs(finalEntries, pathspecs, excludePaths);
    }
    // Calculate stats
    const stats = {
        added: 0,
        deleted: 0,
        modified: 0,
        renamed: 0,
        copied: 0
    };
    for (const entry of finalEntries) {
        switch (entry.status) {
            case DiffStatus.ADDED:
                stats.added++;
                break;
            case DiffStatus.DELETED:
                stats.deleted++;
                break;
            case DiffStatus.MODIFIED:
            case DiffStatus.TYPE_CHANGED:
                stats.modified++;
                break;
            case DiffStatus.RENAMED:
                stats.renamed++;
                break;
            case DiffStatus.COPIED:
                stats.copied++;
                break;
        }
    }
    return { entries: finalEntries, stats };
}
/**
 * Detect renames in a set of diff entries
 *
 * This function takes a list of added and deleted files and attempts to
 * match them based on content similarity to detect renames. Supports
 * multiple similarity algorithms and can detect renames across directory moves.
 *
 * @param store - Object store for retrieving blob contents
 * @param entries - Initial diff entries (before rename detection)
 * @param options - Diff options including:
 *   - similarityThreshold: Minimum similarity percentage (0-100, default: 50)
 *   - similarityAlgorithm: Algorithm to use ('hash', 'line', 'chunk', 'auto')
 *   - ignoreWhitespace: Ignore whitespace when computing similarity
 *   - findRenamesFrom: Limit rename sources to specific paths
 *   - breakRewrites: Break complete rewrites into delete/add pairs
 *   - breakRewriteThreshold: Threshold for breaking rewrites (default: 60)
 * @returns Promise resolving to entries with renames detected
 *
 * @example
 * // Basic rename detection
 * const result = await detectRenames(store, entries, { similarityThreshold: 50 })
 *
 * @example
 * // With specific algorithm and whitespace handling
 * const result = await detectRenames(store, entries, {
 *   similarityThreshold: 75,
 *   similarityAlgorithm: 'line',
 *   ignoreWhitespace: true
 * })
 */
export async function detectRenames(store, entries, options = {}) {
    const { similarityThreshold = 50, similarityAlgorithm = 'auto', ignoreWhitespace = false, findRenamesFrom, breakRewrites = false, breakRewriteThreshold = 60 } = options;
    let deleted = entries.filter(e => e.status === DiffStatus.DELETED);
    const added = entries.filter(e => e.status === DiffStatus.ADDED);
    const other = entries.filter(e => e.status !== DiffStatus.DELETED && e.status !== DiffStatus.ADDED);
    // Filter deleted files by findRenamesFrom paths if specified
    if (findRenamesFrom && findRenamesFrom.length > 0) {
        deleted = deleted.filter(e => {
            return findRenamesFrom.some(pattern => {
                if (pattern.includes('*')) {
                    return matchGlob(pattern, e.path);
                }
                return e.path.startsWith(pattern) || e.path === pattern;
            });
        });
    }
    const matchedDeleted = new Set();
    const matchedAdded = new Set();
    const renames = [];
    // Build similarity computation options
    const similarityOptions = {
        algorithm: similarityAlgorithm,
        ignoreWhitespace
    };
    // First pass: find exact renames (same SHA)
    for (const del of deleted) {
        if (matchedDeleted.has(del.path))
            continue;
        for (const add of added) {
            if (matchedAdded.has(add.path))
                continue;
            // Check if same SHA (exact rename)
            if (del.oldSha === add.newSha) {
                matchedDeleted.add(del.path);
                matchedAdded.add(add.path);
                renames.push({
                    path: add.path,
                    oldPath: del.path,
                    status: DiffStatus.RENAMED,
                    oldMode: del.oldMode,
                    newMode: add.newMode,
                    oldSha: del.oldSha,
                    newSha: add.newSha,
                    similarity: 100
                });
                break;
            }
        }
    }
    // Second pass: find similar renames using content comparison
    // Sort by filename similarity first to improve matching quality
    const unmatchedDeleted = deleted.filter(e => !matchedDeleted.has(e.path));
    const unmatchedAdded = added.filter(e => !matchedAdded.has(e.path));
    // Build a matrix of potential matches sorted by filename similarity
    const candidates = [];
    for (const del of unmatchedDeleted) {
        for (const add of unmatchedAdded) {
            // Compute filename similarity for prioritization
            const delName = del.path.split('/').pop() || del.path;
            const addName = add.path.split('/').pop() || add.path;
            const filenameSimilarity = computeFilenameSimilarity(delName, addName);
            candidates.push({ del, add, filenameSimilarity });
        }
    }
    // Sort candidates by filename similarity (descending) for better matching
    candidates.sort((a, b) => b.filenameSimilarity - a.filenameSimilarity);
    // Try to match candidates
    for (const { del, add } of candidates) {
        if (matchedDeleted.has(del.path) || matchedAdded.has(add.path))
            continue;
        // Calculate content similarity if both SHAs exist
        if (del.oldSha && add.newSha) {
            const similarity = await calculateSimilarity(store, del.oldSha, add.newSha, similarityOptions);
            if (similarity >= similarityThreshold) {
                // Check if this should be broken as a rewrite
                if (breakRewrites && similarity < breakRewriteThreshold) {
                    // Treat as delete + add instead of rename
                    continue;
                }
                matchedDeleted.add(del.path);
                matchedAdded.add(add.path);
                renames.push({
                    path: add.path,
                    oldPath: del.path,
                    status: DiffStatus.RENAMED,
                    oldMode: del.oldMode,
                    newMode: add.newMode,
                    oldSha: del.oldSha,
                    newSha: add.newSha,
                    similarity
                });
            }
        }
    }
    // Collect unmatched deleted and added entries
    const result = [...other, ...renames];
    for (const del of deleted) {
        if (!matchedDeleted.has(del.path)) {
            result.push(del);
        }
    }
    for (const add of added) {
        if (!matchedAdded.has(add.path)) {
            result.push(add);
        }
    }
    return result;
}
/**
 * Compute filename similarity for prioritizing rename candidates.
 *
 * @param name1 - First filename
 * @param name2 - Second filename
 * @returns Similarity score (0-100)
 */
function computeFilenameSimilarity(name1, name2) {
    if (name1 === name2)
        return 100;
    // Normalize: remove common prefixes/suffixes like version numbers
    const normalize = (s) => s.toLowerCase().replace(/[._-]/g, '');
    const n1 = normalize(name1);
    const n2 = normalize(name2);
    if (n1 === n2)
        return 90;
    // Check for common substring
    const minLen = Math.min(n1.length, n2.length);
    const maxLen = Math.max(n1.length, n2.length);
    if (minLen === 0)
        return 0;
    // Count matching characters
    let matches = 0;
    for (let i = 0; i < minLen; i++) {
        if (n1[i] === n2[i])
            matches++;
    }
    return Math.round((matches / maxLen) * 100);
}
/**
 * Detect copies in a set of diff entries
 *
 * This function takes a list of diff entries and attempts to detect
 * if any added files are copies of existing files. Supports multiple
 * similarity algorithms and can filter by source paths.
 *
 * @param store - Object store for retrieving blob contents
 * @param entries - Initial diff entries
 * @param existingPaths - Map of existing paths to their SHAs
 * @param options - Diff options including:
 *   - similarityThreshold: Minimum similarity percentage (0-100, default: 50)
 *   - similarityAlgorithm: Algorithm to use ('hash', 'line', 'chunk', 'auto')
 *   - ignoreWhitespace: Ignore whitespace when computing similarity
 *   - findCopiesFrom: Limit copy sources to specific paths
 * @returns Promise resolving to entries with copies detected
 *
 * @example
 * // Basic copy detection
 * const result = await detectCopies(store, entries, existingPaths)
 *
 * @example
 * // With specific source paths
 * const result = await detectCopies(store, entries, existingPaths, {
 *   findCopiesFrom: ['src/templates/*']
 * })
 */
export async function detectCopies(store, entries, existingPaths, options = {}) {
    const { similarityThreshold = 50, similarityAlgorithm = 'auto', ignoreWhitespace = false, findCopiesFrom } = options;
    const result = [];
    // Build similarity computation options
    const similarityOptions = {
        algorithm: similarityAlgorithm,
        ignoreWhitespace
    };
    // Filter existing paths if findCopiesFrom is specified
    let sourcePaths = existingPaths;
    if (findCopiesFrom && findCopiesFrom.length > 0) {
        sourcePaths = new Map();
        for (const [path, sha] of existingPaths) {
            const matches = findCopiesFrom.some(pattern => {
                if (pattern.includes('*')) {
                    return matchGlob(pattern, path);
                }
                return path.startsWith(pattern) || path === pattern;
            });
            if (matches) {
                sourcePaths.set(path, sha);
            }
        }
    }
    for (const entry of entries) {
        if (entry.status !== DiffStatus.ADDED) {
            result.push(entry);
            continue;
        }
        let bestMatch = null;
        let bestSimilarity = 0;
        for (const [path, sha] of sourcePaths) {
            // Check for exact match
            if (sha === entry.newSha) {
                bestMatch = { path, sha };
                bestSimilarity = 100;
                break;
            }
            // Calculate similarity
            if (entry.newSha) {
                const similarity = await calculateSimilarity(store, sha, entry.newSha, similarityOptions);
                if (similarity >= similarityThreshold && similarity > bestSimilarity) {
                    bestMatch = { path, sha };
                    bestSimilarity = similarity;
                }
            }
        }
        if (bestMatch && bestSimilarity >= similarityThreshold) {
            result.push({
                path: entry.path,
                oldPath: bestMatch.path,
                status: DiffStatus.COPIED,
                oldMode: entry.newMode, // Use same mode for copied source
                newMode: entry.newMode,
                oldSha: bestMatch.sha,
                newSha: entry.newSha,
                similarity: bestSimilarity
            });
        }
        else {
            result.push(entry);
        }
    }
    return result;
}
/**
 * Compare a tree to the index (staging area)
 *
 * @param store - Object store for retrieving tree contents
 * @param treeSha - SHA of the tree to compare (typically HEAD)
 * @param index - Index entries to compare against
 * @param options - Diff options
 * @returns Promise resolving to diff result
 */
export async function diffTreeToIndex(store, treeSha, index, options = {}) {
    // Get tree entries
    const treeEntries = new Map();
    if (treeSha !== null) {
        const entries = await walkTree(store, treeSha);
        for (const entry of entries) {
            treeEntries.set(entry.fullPath, { mode: entry.mode, sha: entry.sha });
        }
    }
    // Build index map
    const indexEntries = new Map();
    for (const entry of index) {
        if (entry.stage === 0) {
            indexEntries.set(entry.path, entry);
        }
    }
    const diffEntries = [];
    // Find deleted and modified files
    for (const [path, treeEntry] of treeEntries) {
        const indexEntry = indexEntries.get(path);
        if (!indexEntry) {
            // File was deleted (in index)
            diffEntries.push({
                path,
                status: DiffStatus.DELETED,
                oldMode: treeEntry.mode,
                newMode: null,
                oldSha: treeEntry.sha,
                newSha: null
            });
        }
        else if (treeEntry.sha !== indexEntry.sha || treeEntry.mode !== indexEntry.mode) {
            // File was modified
            diffEntries.push({
                path,
                status: DiffStatus.MODIFIED,
                oldMode: treeEntry.mode,
                newMode: indexEntry.mode,
                oldSha: treeEntry.sha,
                newSha: indexEntry.sha
            });
        }
    }
    // Find added files
    for (const [path, indexEntry] of indexEntries) {
        if (!treeEntries.has(path)) {
            diffEntries.push({
                path,
                status: DiffStatus.ADDED,
                oldMode: null,
                newMode: indexEntry.mode,
                oldSha: null,
                newSha: indexEntry.sha
            });
        }
    }
    // Apply filters if needed
    let finalEntries = diffEntries;
    if (options.pathspecs || options.excludePaths) {
        finalEntries = filterByPathspecs(finalEntries, options.pathspecs, options.excludePaths);
    }
    // Calculate stats
    const stats = {
        added: 0,
        deleted: 0,
        modified: 0,
        renamed: 0,
        copied: 0
    };
    for (const entry of finalEntries) {
        switch (entry.status) {
            case DiffStatus.ADDED:
                stats.added++;
                break;
            case DiffStatus.DELETED:
                stats.deleted++;
                break;
            case DiffStatus.MODIFIED:
                stats.modified++;
                break;
            case DiffStatus.RENAMED:
                stats.renamed++;
                break;
            case DiffStatus.COPIED:
                stats.copied++;
                break;
        }
    }
    return { entries: finalEntries, stats };
}
/**
 * Compare a tree to working directory entries
 *
 * @param store - Object store for retrieving tree contents
 * @param treeSha - SHA of the tree to compare
 * @param workingEntries - Working directory file entries
 * @param options - Diff options
 * @returns Promise resolving to diff result
 */
export async function diffTreeToWorktree(store, treeSha, workingEntries, options = {}) {
    // This is essentially the same as diffTreeToIndex
    // Working directory entries are represented the same way
    return diffTreeToIndex(store, treeSha, workingEntries, options);
}
//# sourceMappingURL=tree-diff.js.map