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
/**
 * Sparse checkout configuration.
 *
 * @description
 * Contains settings for sparse checkout behavior including
 * whether cone mode is enabled and current patterns.
 *
 * @example
 * ```typescript
 * const config: SparseConfig = {
 *   enabled: true,
 *   cone: true,
 *   sparseIndex: true,
 *   patterns: ['src/', 'docs/']
 * }
 * ```
 */
export interface SparseConfig {
    /** Whether sparse checkout is enabled */
    enabled: boolean;
    /** Whether cone mode is enabled (directory-based) */
    cone: boolean;
    /** Whether sparse index optimization is enabled */
    sparseIndex: boolean;
    /** Current sparse-checkout patterns */
    patterns: string[];
}
/**
 * Options for enabling sparse checkout.
 *
 * @description
 * Controls sparse checkout initialization including mode selection
 * and initial patterns.
 */
export interface EnableSparseOptions {
    /**
     * Enable cone mode for directory-based sparsity.
     * Cone mode is faster and recommended for most use cases.
     * Default: true
     */
    cone?: boolean;
    /**
     * Enable sparse index optimization.
     * Reduces index size by collapsing sparse directories.
     * Default: true when cone mode is enabled
     */
    sparseIndex?: boolean;
    /**
     * Initial patterns to include.
     * In cone mode, these should be directory paths.
     */
    patterns?: string[];
    /**
     * If true, validate but don't actually enable.
     */
    dryRun?: boolean;
}
/**
 * Options for disabling sparse checkout.
 */
export interface DisableSparseOptions {
    /** If true, validate but don't actually disable */
    dryRun?: boolean;
}
/**
 * Options for adding sparse patterns.
 */
export interface AddSparseOptions {
    /** If true, validate but don't actually add */
    dryRun?: boolean;
}
/**
 * Options for setting sparse patterns.
 */
export interface SetSparseOptions {
    /** If true, validate but don't actually set */
    dryRun?: boolean;
    /** Whether to use stdin input (for compatibility) */
    stdin?: boolean;
}
/**
 * A sparse index entry representing a collapsed tree or file.
 *
 * @description
 * In a sparse index, directories outside the sparse cone are
 * represented as tree entries instead of individual file entries.
 */
export interface SparseIndexEntry {
    /** Entry path (relative to repo root) */
    path: string;
    /** Entry mode (e.g., 100644 for file, 040000 for tree) */
    mode: number;
    /** Object SHA (blob for files, tree for sparse dirs) */
    sha: string;
    /** Flags including stage and skip-worktree bit */
    flags: number;
    /** True if this is a sparse directory (collapsed tree) */
    isSparseDirectory: boolean;
    /** True if skip-worktree flag is set */
    skipWorktree: boolean;
}
/**
 * Sparse checkout status information.
 */
export interface SparseStatus {
    /** Whether sparse checkout is enabled */
    enabled: boolean;
    /** Whether cone mode is active */
    cone: boolean;
    /** Whether sparse index is enabled */
    sparseIndex: boolean;
    /** Number of patterns defined */
    patternCount: number;
    /** List of included directories (cone mode) */
    includedDirs: string[];
    /** List of excluded patterns */
    excludedPatterns: string[];
}
/**
 * Result of a sparse checkout operation.
 */
export interface SparseResult {
    /** Whether the operation succeeded */
    success: boolean;
    /** Number of files affected */
    filesAffected: number;
    /** Directories added to sparse set */
    addedDirs: string[];
    /** Directories removed from sparse set */
    removedDirs: string[];
    /** Any warnings generated */
    warnings: string[];
}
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
export declare class SparseError extends Error {
    readonly code: SparseErrorCode;
    readonly details?: string | undefined;
    /**
     * Create a new SparseError.
     *
     * @param message - Human-readable error description
     * @param code - Error code for programmatic handling
     * @param details - Additional error context
     */
    constructor(message: string, code: SparseErrorCode, details?: string | undefined);
}
/**
 * Error codes for sparse checkout operations.
 *
 * @description
 * - `NOT_ENABLED`: Sparse checkout is not enabled
 * - `ALREADY_ENABLED`: Sparse checkout is already enabled
 * - `INVALID_PATTERN`: Invalid sparse-checkout pattern
 * - `CONE_CONFLICT`: Pattern conflicts with cone mode rules
 * - `NO_PATTERNS`: No patterns specified
 * - `DIRTY_WORKTREE`: Working tree has uncommitted changes
 * - `NOT_A_REPO`: Target is not a git repository
 * - `INDEX_LOCKED`: Index file is locked
 */
export type SparseErrorCode = 'NOT_ENABLED' | 'ALREADY_ENABLED' | 'INVALID_PATTERN' | 'CONE_CONFLICT' | 'NO_PATTERNS' | 'DIRTY_WORKTREE' | 'NOT_A_REPO' | 'INDEX_LOCKED';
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
export declare class SparseManager {
    /** Path to .git directory */
    private gitDir;
    /** Path to working directory */
    private workDir;
    /**
     * Create a new SparseManager.
     *
     * @param gitDir - Path to the .git directory
     * @param workDir - Path to the working directory (repo root)
     */
    constructor(gitDir: string, workDir: string);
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
    enable(options?: EnableSparseOptions): Promise<SparseConfig>;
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
    disable(options?: DisableSparseOptions): Promise<void>;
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
    add(patterns: string[], options?: AddSparseOptions): Promise<string[]>;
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
    set(patterns: string[], options?: SetSparseOptions): Promise<string[]>;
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
    list(): Promise<string[]>;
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
    status(): Promise<SparseStatus>;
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
    getConfig(): Promise<SparseConfig>;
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
    init(patterns?: string[]): Promise<SparseConfig>;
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
    reapply(): Promise<SparseResult>;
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
    matchesPattern(filePath: string): Promise<boolean>;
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
    createSparseEntry(dirPath: string, treeSha: string): SparseIndexEntry;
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
    shouldExpandDirectory(dirPath: string): Promise<boolean>;
    /**
     * Read patterns from sparse-checkout file.
     */
    private readPatterns;
    /**
     * Write patterns to sparse-checkout file.
     */
    private writePatterns;
    /**
     * Normalize patterns for the current mode.
     */
    private normalizePatterns;
    /**
     * Validate patterns for cone mode.
     */
    private validateConePatterns;
    /**
     * Merge new patterns with existing patterns.
     */
    private mergePatterns;
    /**
     * Check if path matches cone mode patterns.
     */
    private matchesConePattern;
    /**
     * Check if path matches gitignore-style patterns.
     */
    private matchesGitignorePattern;
    /**
     * Test if a path matches a single pattern.
     */
    private pathMatchesPattern;
    /**
     * Get a git config value.
     */
    private getGitConfig;
    /**
     * Set a git config value.
     */
    private setGitConfig;
    /**
     * Unset a git config value.
     */
    private unsetGitConfig;
}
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
export declare function enableSparseCheckout(gitDir: string, workDir: string, options?: EnableSparseOptions): Promise<SparseConfig>;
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
export declare function disableSparseCheckout(gitDir: string, workDir: string, options?: DisableSparseOptions): Promise<void>;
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
export declare function setSparseCheckout(gitDir: string, workDir: string, patterns: string[], options?: SetSparseOptions): Promise<string[]>;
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
export declare function addSparsePatterns(gitDir: string, workDir: string, patterns: string[], options?: AddSparseOptions): Promise<string[]>;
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
export declare function listSparsePatterns(gitDir: string): Promise<string[]>;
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
export declare function getSparseStatus(gitDir: string, workDir: string): Promise<SparseStatus>;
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
export declare function initSparseCheckout(gitDir: string, workDir: string, patterns?: string[]): Promise<SparseConfig>;
//# sourceMappingURL=sparse.d.ts.map