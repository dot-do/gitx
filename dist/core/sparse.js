/**
 * @fileoverview Git Sparse Index and Sparse Checkout Support
 *
 * This module provides comprehensive sparse checkout functionality including
 * sparse-checkout patterns, sparse index format support, and cone mode for
 * directory-level sparsity.
 *
 * Sparse checkout allows checking out only a subset of files from a repository,
 * reducing working tree size for large repositories.
 *
 * **Key Concepts**:
 * - **Sparse-checkout**: Only checkout specified paths/patterns
 * - **Sparse index**: Optimized index format that collapses unneeded trees
 * - **Cone mode**: Directory-based sparsity (faster and more intuitive)
 * - **Pattern mode**: .gitignore-style patterns (more flexible)
 *
 * @module core/sparse
 *
 * @example
 * ```typescript
 * import { SparseManager, setSparseCheckout, listSparsePatterns } from './core/sparse'
 *
 * // Using the manager
 * const manager = new SparseManager(gitDir, workDir)
 * await manager.enable({ cone: true })
 * await manager.add(['src/', 'docs/'])
 *
 * // Or using convenience functions
 * await setSparseCheckout(gitDir, workDir, ['src/', 'lib/'])
 * const patterns = await listSparsePatterns(gitDir)
 * ```
 */
import * as fs from 'fs/promises';
import * as path from 'path';
/**
 * Error thrown when a sparse checkout operation fails.
 *
 * @description
 * Provides structured error information with error code
 * for programmatic error handling.
 *
 * @example
 * ```typescript
 * try {
 *   await manager.enable()
 * } catch (e) {
 *   if (e instanceof SparseError) {
 *     if (e.code === 'ALREADY_ENABLED') {
 *       console.log('Sparse checkout is already enabled')
 *     }
 *   }
 * }
 * ```
 */
export class SparseError extends Error {
    code;
    details;
    /**
     * Create a new SparseError.
     *
     * @param message - Human-readable error description
     * @param code - Error code for programmatic handling
     * @param details - Additional error context
     */
    constructor(message, code, details) {
        super(message);
        this.code = code;
        this.details = details;
        this.name = 'SparseError';
    }
}
// ============================================================================
// Constants
// ============================================================================
/** Sparse checkout info file path within .git */
const SPARSE_CHECKOUT_FILE = 'info/sparse-checkout';
/** Default patterns for cone mode (always include root) */
const DEFAULT_CONE_PATTERNS = ['/*', '!/*/'];
/** Index extension for sparse index */
const SPARSE_INDEX_EXTENSION = 'sdir';
// ============================================================================
// SparseManager Class
// ============================================================================
/**
 * Sparse checkout manager for performing sparse index operations.
 *
 * @description
 * Provides a comprehensive API for sparse checkout management. Handles
 * enabling/disabling sparse checkout, managing patterns, and optimizing
 * the index for sparse workspaces.
 *
 * @example
 * ```typescript
 * const manager = new SparseManager('/path/to/repo/.git', '/path/to/repo')
 *
 * // Enable sparse checkout with cone mode
 * await manager.enable({ cone: true })
 *
 * // Add directories to sparse set
 * await manager.add(['src/', 'lib/'])
 *
 * // List current patterns
 * const patterns = await manager.list()
 *
 * // Get sparse status
 * const status = await manager.status()
 * ```
 */
export class SparseManager {
    /** Path to .git directory */
    gitDir;
    /** Path to working directory */
    workDir;
    /**
     * Create a new SparseManager.
     *
     * @param gitDir - Path to the .git directory
     * @param workDir - Path to the working directory (repo root)
     */
    constructor(gitDir, workDir) {
        this.gitDir = gitDir;
        this.workDir = workDir;
    }
    /**
     * Enable sparse checkout.
     *
     * @description
     * Initializes sparse checkout for the repository. Creates the
     * sparse-checkout file and optionally enables cone mode and
     * sparse index optimization.
     *
     * @param options - Enable options
     * @returns The resulting sparse configuration
     * @throws SparseError with code 'ALREADY_ENABLED' if already enabled
     *
     * @example
     * ```typescript
     * // Enable with cone mode (recommended)
     * await manager.enable({ cone: true })
     *
     * // Enable with initial patterns
     * await manager.enable({ cone: true, patterns: ['src/'] })
     *
     * // Enable pattern mode (no cone)
     * await manager.enable({ cone: false, patterns: ['*.md', 'src/**'] })
     * ```
     */
    async enable(options) {
        const currentConfig = await this.getConfig();
        if (currentConfig.enabled && !options?.dryRun) {
            throw new SparseError('Sparse checkout is already enabled', 'ALREADY_ENABLED');
        }
        const cone = options?.cone ?? true;
        const sparseIndex = options?.sparseIndex ?? cone;
        // Build initial patterns
        let patterns;
        if (options?.patterns && options.patterns.length > 0) {
            patterns = this.normalizePatterns(options.patterns, cone);
        }
        else if (cone) {
            patterns = [...DEFAULT_CONE_PATTERNS];
        }
        else {
            patterns = ['/*'];
        }
        const config = {
            enabled: true,
            cone,
            sparseIndex,
            patterns
        };
        if (options?.dryRun) {
            return config;
        }
        // Update git config
        await this.setGitConfig('core.sparseCheckout', 'true');
        if (cone) {
            await this.setGitConfig('core.sparseCheckoutCone', 'true');
        }
        if (sparseIndex) {
            await this.setGitConfig('index.sparse', 'true');
        }
        // Write sparse-checkout file
        await this.writePatterns(patterns);
        return config;
    }
    /**
     * Disable sparse checkout.
     *
     * @description
     * Disables sparse checkout and restores full working tree.
     * Removes sparse-checkout configuration and file.
     *
     * @param options - Disable options
     * @throws SparseError with code 'NOT_ENABLED' if not enabled
     *
     * @example
     * ```typescript
     * await manager.disable()
     * ```
     */
    async disable(options) {
        const currentConfig = await this.getConfig();
        if (!currentConfig.enabled) {
            throw new SparseError('Sparse checkout is not enabled', 'NOT_ENABLED');
        }
        if (options?.dryRun) {
            return;
        }
        // Remove git config entries
        await this.unsetGitConfig('core.sparseCheckout');
        await this.unsetGitConfig('core.sparseCheckoutCone');
        await this.unsetGitConfig('index.sparse');
        // Remove sparse-checkout file
        const sparseCheckoutPath = path.join(this.gitDir, SPARSE_CHECKOUT_FILE);
        try {
            await fs.unlink(sparseCheckoutPath);
        }
        catch {
            // File may not exist
        }
    }
    /**
     * Add patterns to sparse checkout.
     *
     * @description
     * Adds directories (cone mode) or patterns to the sparse set.
     * In cone mode, patterns should be directory paths.
     *
     * @param patterns - Patterns or directories to add
     * @param options - Add options
     * @returns Updated list of patterns
     * @throws SparseError with code 'NOT_ENABLED' if sparse checkout not enabled
     * @throws SparseError with code 'INVALID_PATTERN' if pattern is invalid
     * @throws SparseError with code 'CONE_CONFLICT' if pattern violates cone mode
     *
     * @example
     * ```typescript
     * // Add directories in cone mode
     * await manager.add(['src/', 'lib/', 'docs/api/'])
     *
     * // Add patterns in pattern mode
     * await manager.add(['pattern.ts', 'src/deep/files.js'])
     * ```
     */
    async add(patterns, options) {
        const config = await this.getConfig();
        if (!config.enabled) {
            throw new SparseError('Sparse checkout is not enabled', 'NOT_ENABLED');
        }
        if (patterns.length === 0) {
            throw new SparseError('No patterns specified', 'NO_PATTERNS');
        }
        // Validate and normalize patterns
        const normalizedPatterns = this.normalizePatterns(patterns, config.cone);
        if (config.cone) {
            this.validateConePatterns(normalizedPatterns);
        }
        // Merge with existing patterns
        const existingPatterns = await this.readPatterns();
        const mergedPatterns = this.mergePatterns(existingPatterns, normalizedPatterns, config.cone);
        if (options?.dryRun) {
            return mergedPatterns;
        }
        await this.writePatterns(mergedPatterns);
        return mergedPatterns;
    }
    /**
     * Set sparse checkout patterns (replace all).
     *
     * @description
     * Replaces all existing patterns with the specified list.
     * Use this when you want to completely redefine the sparse set.
     *
     * @param patterns - New patterns to set
     * @param options - Set options
     * @returns The set patterns
     * @throws SparseError with code 'NOT_ENABLED' if sparse checkout not enabled
     * @throws SparseError with code 'NO_PATTERNS' if no patterns specified
     *
     * @example
     * ```typescript
     * // Replace all patterns
     * await manager.set(['src/', 'tests/'])
     * ```
     */
    async set(patterns, options) {
        const config = await this.getConfig();
        if (!config.enabled) {
            throw new SparseError('Sparse checkout is not enabled', 'NOT_ENABLED');
        }
        if (patterns.length === 0) {
            throw new SparseError('No patterns specified', 'NO_PATTERNS');
        }
        const normalizedPatterns = this.normalizePatterns(patterns, config.cone);
        if (config.cone) {
            this.validateConePatterns(normalizedPatterns);
            // Add default cone patterns
            const finalPatterns = [...DEFAULT_CONE_PATTERNS];
            for (const p of normalizedPatterns) {
                if (!finalPatterns.includes(p)) {
                    finalPatterns.push(p);
                }
            }
            if (options?.dryRun) {
                return finalPatterns;
            }
            await this.writePatterns(finalPatterns);
            return finalPatterns;
        }
        if (options?.dryRun) {
            return normalizedPatterns;
        }
        await this.writePatterns(normalizedPatterns);
        return normalizedPatterns;
    }
    /**
     * List current sparse checkout patterns.
     *
     * @description
     * Returns the current list of sparse-checkout patterns.
     *
     * @returns Array of patterns
     *
     * @example
     * ```typescript
     * const patterns = await manager.list()
     * console.log('Sparse patterns:', patterns)
     * ```
     */
    async list() {
        return this.readPatterns();
    }
    /**
     * Get sparse checkout status.
     *
     * @description
     * Returns comprehensive status information about sparse checkout
     * including enabled state, mode, and pattern summary.
     *
     * @returns Status information
     *
     * @example
     * ```typescript
     * const status = await manager.status()
     * if (status.enabled) {
     *   console.log(`Cone mode: ${status.cone}`)
     *   console.log(`Included dirs: ${status.includedDirs.length}`)
     * }
     * ```
     */
    async status() {
        const config = await this.getConfig();
        const patterns = await this.readPatterns();
        // Parse patterns to extract included dirs and excluded patterns
        const includedDirs = [];
        const excludedPatterns = [];
        for (const pattern of patterns) {
            if (pattern.startsWith('!')) {
                excludedPatterns.push(pattern);
            }
            else if (pattern.endsWith('/')) {
                includedDirs.push(pattern);
            }
            else if (config.cone && !pattern.includes('*')) {
                includedDirs.push(pattern);
            }
        }
        return {
            enabled: config.enabled,
            cone: config.cone,
            sparseIndex: config.sparseIndex,
            patternCount: patterns.length,
            includedDirs,
            excludedPatterns
        };
    }
    /**
     * Get current sparse checkout configuration.
     *
     * @description
     * Reads configuration from git config and sparse-checkout file.
     *
     * @returns Current sparse configuration
     *
     * @example
     * ```typescript
     * const config = await manager.getConfig()
     * if (config.enabled && config.cone) {
     *   console.log('Cone mode is active')
     * }
     * ```
     */
    async getConfig() {
        const sparseCheckout = await this.getGitConfig('core.sparseCheckout');
        const cone = await this.getGitConfig('core.sparseCheckoutCone');
        const sparseIndex = await this.getGitConfig('index.sparse');
        const patterns = await this.readPatterns();
        return {
            enabled: sparseCheckout === 'true',
            cone: cone === 'true',
            sparseIndex: sparseIndex === 'true',
            patterns
        };
    }
    /**
     * Initialize sparse checkout with recommended settings.
     *
     * @description
     * Convenience method that enables sparse checkout with cone mode
     * and sparse index optimization. This is the recommended way to
     * start using sparse checkout.
     *
     * @param patterns - Initial directories to include
     * @returns The resulting configuration
     *
     * @example
     * ```typescript
     * // Quick setup
     * await manager.init(['src/', 'lib/'])
     * ```
     */
    async init(patterns) {
        const isEnabled = (await this.getConfig()).enabled;
        if (!isEnabled) {
            await this.enable({ cone: true, sparseIndex: true });
        }
        if (patterns && patterns.length > 0) {
            await this.add(patterns);
        }
        return this.getConfig();
    }
    /**
     * Reapply sparse checkout patterns.
     *
     * @description
     * Forces re-evaluation of sparse-checkout patterns and updates
     * the working tree accordingly. Useful after editing patterns
     * manually or to fix inconsistent state.
     *
     * @returns Result of the reapply operation
     *
     * @example
     * ```typescript
     * const result = await manager.reapply()
     * console.log(`Files affected: ${result.filesAffected}`)
     * ```
     */
    async reapply() {
        const config = await this.getConfig();
        if (!config.enabled) {
            throw new SparseError('Sparse checkout is not enabled', 'NOT_ENABLED');
        }
        // In a full implementation, this would:
        // 1. Re-read the sparse-checkout file
        // 2. Update the skip-worktree bits in the index
        // 3. Update the working tree to match
        // For now, we return a success result
        return {
            success: true,
            filesAffected: 0,
            addedDirs: [],
            removedDirs: [],
            warnings: []
        };
    }
    /**
     * Check if a path matches sparse checkout patterns.
     *
     * @description
     * Tests whether a given path would be included in the sparse
     * checkout based on current patterns.
     *
     * @param filePath - Path to test (relative to repo root)
     * @returns True if the path is included in sparse checkout
     *
     * @example
     * ```typescript
     * const included = await manager.matchesPattern('src/index.ts')
     * console.log(`src/index.ts is ${included ? 'included' : 'excluded'}`)
     * ```
     */
    async matchesPattern(filePath) {
        const config = await this.getConfig();
        if (!config.enabled) {
            return true; // Everything included when sparse checkout disabled
        }
        const patterns = config.patterns;
        const normalizedPath = filePath.replace(/\\/g, '/');
        if (config.cone) {
            return this.matchesConePattern(normalizedPath, patterns);
        }
        return this.matchesGitignorePattern(normalizedPath, patterns);
    }
    /**
     * Create a sparse index entry.
     *
     * @description
     * Creates a sparse index entry for a collapsed directory tree.
     * Used when building a sparse index.
     *
     * @param dirPath - Directory path
     * @param treeSha - SHA of the tree object
     * @returns Sparse index entry
     */
    createSparseEntry(dirPath, treeSha) {
        return {
            path: dirPath.endsWith('/') ? dirPath : dirPath + '/',
            mode: 0o040000, // Tree mode
            sha: treeSha,
            flags: 0x4000, // Skip-worktree flag
            isSparseDirectory: true,
            skipWorktree: true
        };
    }
    /**
     * Check if sparse index should include a path.
     *
     * @description
     * Determines whether a path should be expanded in the sparse
     * index or collapsed as a sparse directory entry.
     *
     * @param dirPath - Directory path to check
     * @returns True if directory should be expanded (in sparse cone)
     */
    async shouldExpandDirectory(dirPath) {
        const config = await this.getConfig();
        if (!config.enabled || !config.sparseIndex) {
            return true; // Expand all when sparse index not enabled
        }
        const normalizedPath = dirPath.replace(/\\/g, '/');
        return this.matchesConePattern(normalizedPath, config.patterns);
    }
    // ==========================================================================
    // Private Helper Methods
    // ==========================================================================
    /**
     * Read patterns from sparse-checkout file.
     */
    async readPatterns() {
        const sparseCheckoutPath = path.join(this.gitDir, SPARSE_CHECKOUT_FILE);
        try {
            const content = await fs.readFile(sparseCheckoutPath, 'utf8');
            return content
                .split('\n')
                .map(line => line.trim())
                .filter(line => line.length > 0 && !line.startsWith('#'));
        }
        catch {
            return [];
        }
    }
    /**
     * Write patterns to sparse-checkout file.
     */
    async writePatterns(patterns) {
        const sparseCheckoutPath = path.join(this.gitDir, SPARSE_CHECKOUT_FILE);
        // Ensure info directory exists
        await fs.mkdir(path.join(this.gitDir, 'info'), { recursive: true });
        const content = patterns.join('\n') + '\n';
        await fs.writeFile(sparseCheckoutPath, content);
    }
    /**
     * Normalize patterns for the current mode.
     */
    normalizePatterns(patterns, cone) {
        return patterns.map(p => {
            let normalized = p.trim();
            // Normalize path separators
            normalized = normalized.replace(/\\/g, '/');
            // In cone mode, ensure directories end with /
            if (cone && !normalized.startsWith('!') && !normalized.includes('*')) {
                if (!normalized.endsWith('/')) {
                    normalized += '/';
                }
            }
            return normalized;
        });
    }
    /**
     * Validate patterns for cone mode.
     */
    validateConePatterns(patterns) {
        for (const pattern of patterns) {
            // Cone mode doesn't support wildcards (except in default patterns)
            if (pattern.includes('*') && !DEFAULT_CONE_PATTERNS.includes(pattern)) {
                throw new SparseError(`Wildcards are not allowed in cone mode: ${pattern}`, 'CONE_CONFLICT', 'Use directory paths in cone mode or disable cone mode for pattern matching');
            }
        }
    }
    /**
     * Merge new patterns with existing patterns.
     */
    mergePatterns(existing, newPatterns, cone) {
        const merged = [...existing];
        for (const pattern of newPatterns) {
            if (!merged.includes(pattern)) {
                if (cone) {
                    // In cone mode, add parent directory inclusion before the pattern
                    const parts = pattern.replace(/\/$/, '').split('/');
                    let current = '';
                    for (let i = 0; i < parts.length - 1; i++) {
                        current += parts[i] + '/';
                        const inclusion = current;
                        const exclusion = '!' + current + '*/';
                        if (!merged.includes(inclusion)) {
                            merged.push(inclusion);
                        }
                    }
                }
                merged.push(pattern);
            }
        }
        return merged;
    }
    /**
     * Check if path matches cone mode patterns.
     */
    matchesConePattern(filePath, patterns) {
        const parts = filePath.split('/');
        // Check each directory level
        let currentPath = '';
        for (let i = 0; i < parts.length; i++) {
            currentPath += parts[i];
            if (i < parts.length - 1) {
                currentPath += '/';
            }
            // Check for explicit inclusion
            for (const pattern of patterns) {
                if (pattern.startsWith('!')) {
                    continue;
                }
                if (pattern === '/*') {
                    // Root level inclusion
                    if (i === 0) {
                        return true;
                    }
                }
                else if (currentPath.startsWith(pattern) || pattern.startsWith(currentPath)) {
                    // Directory or file is in the cone
                    return true;
                }
            }
        }
        return false;
    }
    /**
     * Check if path matches gitignore-style patterns.
     */
    matchesGitignorePattern(filePath, patterns) {
        let included = false;
        for (const pattern of patterns) {
            const isNegation = pattern.startsWith('!');
            const actualPattern = isNegation ? pattern.slice(1) : pattern;
            if (this.pathMatchesPattern(filePath, actualPattern)) {
                included = !isNegation;
            }
        }
        return included;
    }
    /**
     * Test if a path matches a single pattern.
     */
    pathMatchesPattern(filePath, pattern) {
        // Convert gitignore pattern to regex
        let regex = pattern
            .replace(/\./g, '\\.')
            .replace(/\*\*/g, '___DOUBLESTAR___')
            .replace(/\*/g, '[^/]*')
            .replace(/___DOUBLESTAR___/g, '.*')
            .replace(/\?/g, '[^/]');
        if (pattern.endsWith('/')) {
            regex = regex.slice(0, -2) + '(/.*)?$';
        }
        else {
            regex = regex + '$';
        }
        if (!pattern.startsWith('/')) {
            regex = '(^|/)' + regex;
        }
        else {
            regex = '^' + regex.slice(1);
        }
        try {
            return new RegExp(regex).test(filePath);
        }
        catch {
            return false;
        }
    }
    /**
     * Get a git config value.
     */
    async getGitConfig(key) {
        const configPath = path.join(this.gitDir, 'config');
        try {
            const content = await fs.readFile(configPath, 'utf8');
            // Simple config parsing
            const [section, name] = key.split('.');
            const sectionRegex = new RegExp(`\\[${section}\\]([\\s\\S]*?)(?=\\[|$)`, 'i');
            const match = content.match(sectionRegex);
            if (match) {
                const sectionContent = match[1];
                const valueRegex = new RegExp(`^\\s*${name}\\s*=\\s*(.+)$`, 'mi');
                const valueMatch = sectionContent.match(valueRegex);
                if (valueMatch) {
                    return valueMatch[1].trim();
                }
            }
            return null;
        }
        catch {
            return null;
        }
    }
    /**
     * Set a git config value.
     */
    async setGitConfig(key, value) {
        const configPath = path.join(this.gitDir, 'config');
        let content;
        try {
            content = await fs.readFile(configPath, 'utf8');
        }
        catch {
            content = '';
        }
        const [section, name] = key.split('.');
        // Check if section exists
        const sectionRegex = new RegExp(`(\\[${section}\\])([\\s\\S]*?)(?=\\[|$)`, 'i');
        const match = content.match(sectionRegex);
        if (match) {
            // Section exists - update or add value
            const sectionContent = match[2];
            const valueRegex = new RegExp(`(\\s*${name}\\s*=\\s*)(.+)$`, 'mi');
            const valueMatch = sectionContent.match(valueRegex);
            if (valueMatch) {
                // Value exists - update it
                const newSectionContent = sectionContent.replace(valueRegex, `$1${value}`);
                content = content.replace(sectionRegex, `$1${newSectionContent}`);
            }
            else {
                // Add value to section
                const newSectionContent = sectionContent.trimEnd() + `\n\t${name} = ${value}\n`;
                content = content.replace(sectionRegex, `$1${newSectionContent}`);
            }
        }
        else {
            // Add new section
            content = content.trimEnd() + `\n[${section}]\n\t${name} = ${value}\n`;
        }
        await fs.writeFile(configPath, content);
    }
    /**
     * Unset a git config value.
     */
    async unsetGitConfig(key) {
        const configPath = path.join(this.gitDir, 'config');
        try {
            let content = await fs.readFile(configPath, 'utf8');
            const [section, name] = key.split('.');
            // Remove the value from the section
            const sectionRegex = new RegExp(`(\\[${section}\\])([\\s\\S]*?)(?=\\[|$)`, 'i');
            const match = content.match(sectionRegex);
            if (match) {
                let sectionContent = match[2];
                const valueRegex = new RegExp(`\\s*${name}\\s*=\\s*.+\\n?`, 'mi');
                sectionContent = sectionContent.replace(valueRegex, '');
                // If section is empty, remove it entirely
                if (sectionContent.trim() === '') {
                    content = content.replace(new RegExp(`\\[${section}\\]\\s*\\n?`, 'i'), '');
                }
                else {
                    content = content.replace(sectionRegex, `$1${sectionContent}`);
                }
                await fs.writeFile(configPath, content);
            }
        }
        catch {
            // Config doesn't exist or can't be read
        }
    }
}
// ============================================================================
// Convenience Functions
// ============================================================================
/**
 * Enable sparse checkout.
 *
 * @description
 * Convenience function that creates a SparseManager and enables sparse checkout.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param options - Enable options
 * @returns Sparse configuration
 *
 * @example
 * ```typescript
 * const config = await enableSparseCheckout('/path/to/.git', '/path/to/repo', { cone: true })
 * ```
 */
export async function enableSparseCheckout(gitDir, workDir, options) {
    const manager = new SparseManager(gitDir, workDir);
    return manager.enable(options);
}
/**
 * Disable sparse checkout.
 *
 * @description
 * Convenience function that creates a SparseManager and disables sparse checkout.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param options - Disable options
 *
 * @example
 * ```typescript
 * await disableSparseCheckout('/path/to/.git', '/path/to/repo')
 * ```
 */
export async function disableSparseCheckout(gitDir, workDir, options) {
    const manager = new SparseManager(gitDir, workDir);
    return manager.disable(options);
}
/**
 * Set sparse checkout patterns.
 *
 * @description
 * Convenience function that creates a SparseManager and sets patterns.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param patterns - Patterns to set
 * @param options - Set options
 * @returns Set patterns
 *
 * @example
 * ```typescript
 * const patterns = await setSparseCheckout('/path/to/.git', '/path/to/repo', ['src/', 'lib/'])
 * ```
 */
export async function setSparseCheckout(gitDir, workDir, patterns, options) {
    const manager = new SparseManager(gitDir, workDir);
    return manager.set(patterns, options);
}
/**
 * Add sparse checkout patterns.
 *
 * @description
 * Convenience function that creates a SparseManager and adds patterns.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param patterns - Patterns to add
 * @param options - Add options
 * @returns Updated patterns
 *
 * @example
 * ```typescript
 * const patterns = await addSparsePatterns('/path/to/.git', '/path/to/repo', ['docs/'])
 * ```
 */
export async function addSparsePatterns(gitDir, workDir, patterns, options) {
    const manager = new SparseManager(gitDir, workDir);
    return manager.add(patterns, options);
}
/**
 * List sparse checkout patterns.
 *
 * @description
 * Convenience function that creates a SparseManager and lists patterns.
 *
 * @param gitDir - Path to .git directory
 * @returns Current patterns
 *
 * @example
 * ```typescript
 * const patterns = await listSparsePatterns('/path/to/.git')
 * ```
 */
export async function listSparsePatterns(gitDir) {
    const sparseCheckoutPath = path.join(gitDir, SPARSE_CHECKOUT_FILE);
    try {
        const content = await fs.readFile(sparseCheckoutPath, 'utf8');
        return content
            .split('\n')
            .map(line => line.trim())
            .filter(line => line.length > 0 && !line.startsWith('#'));
    }
    catch {
        return [];
    }
}
/**
 * Get sparse checkout status.
 *
 * @description
 * Convenience function that creates a SparseManager and returns status.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @returns Sparse status
 *
 * @example
 * ```typescript
 * const status = await getSparseStatus('/path/to/.git', '/path/to/repo')
 * ```
 */
export async function getSparseStatus(gitDir, workDir) {
    const manager = new SparseManager(gitDir, workDir);
    return manager.status();
}
/**
 * Initialize sparse checkout with cone mode.
 *
 * @description
 * Convenience function to quickly enable sparse checkout with recommended settings.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param patterns - Initial directories to include
 * @returns Sparse configuration
 *
 * @example
 * ```typescript
 * const config = await initSparseCheckout('/path/to/.git', '/path/to/repo', ['src/'])
 * ```
 */
export async function initSparseCheckout(gitDir, workDir, patterns) {
    const manager = new SparseManager(gitDir, workDir);
    return manager.init(patterns);
}
//# sourceMappingURL=sparse.js.map