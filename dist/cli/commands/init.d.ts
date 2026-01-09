/**
 * @fileoverview gitx init command
 *
 * This module implements the `gitx init` command which initializes
 * a new git repository. It supports:
 * - Creating a new repository in a directory
 * - Creating bare repositories (--bare)
 * - Specifying initial branch name (--initial-branch / -b)
 * - Using custom templates (--template)
 * - Shared repository modes (--shared)
 * - Separate git directory (--separate-git-dir)
 * - Quiet mode (--quiet / -q)
 *
 * @module cli/commands/init
 *
 * @example
 * // Initialize a repository in current directory
 * await initRepository(cwd)
 *
 * @example
 * // Initialize a bare repository
 * await initBare('/path/to/repo.git')
 *
 * @example
 * // Initialize with custom branch name
 * await initRepository(cwd, { initialBranch: 'develop' })
 */
import type { CommandContext } from '../index';
/**
 * Options for the init command.
 *
 * @description Configuration options that control the behavior
 * of the init command.
 */
export interface InitOptions {
    /** Create a bare repository */
    bare?: boolean;
    /** Name for the initial branch */
    initialBranch?: string;
    /** Shared repository mode: 'false', 'true', 'umask', 'group', 'all', or octal */
    shared?: string;
    /** Suppress output messages */
    quiet?: boolean;
    /** Path to template directory */
    template?: string;
    /** Store git directory elsewhere */
    separateGitDir?: string;
    /** Hash algorithm: 'sha1' or 'sha256' */
    objectFormat?: 'sha1' | 'sha256';
}
/**
 * Result of an init operation.
 *
 * @description Contains information about the initialized repository.
 */
export interface InitResult {
    /** Whether initialization succeeded */
    success: boolean;
    /** Path to the repository working directory */
    path: string;
    /** Path to the .git directory */
    gitDir: string;
    /** Whether this is a bare repository */
    bare: boolean;
    /** Whether an existing repository was reinitialized */
    reinitialized: boolean;
    /** Shared repository mode if set */
    shared?: string;
    /** Object format used */
    objectFormat?: 'sha1' | 'sha256';
}
/**
 * Initialize a new git repository.
 *
 * @param repoPath - Path where the repository should be created
 * @param options - Init options
 * @returns Result of the init operation
 *
 * @throws {Error} Not implemented yet
 */
export declare function initRepository(repoPath: string, options?: InitOptions): Promise<InitResult>;
/**
 * Initialize a bare repository.
 *
 * @param repoPath - Path where the bare repository should be created
 * @param options - Init options (bare is always true)
 * @returns Result of the init operation
 *
 * @throws {Error} Not implemented yet
 */
export declare function initBare(repoPath: string, options?: Omit<InitOptions, 'bare'>): Promise<InitResult>;
/**
 * Get the initial branch name to use.
 *
 * @param branchName - Optional branch name override
 * @returns The branch name to use for initial HEAD
 *
 * @throws {Error} Not implemented yet
 */
export declare function createInitialBranch(branchName?: string): string;
/**
 * CLI command handler for `gitx init`.
 *
 * @param ctx - Command context from CLI
 *
 * @throws {Error} Not implemented yet
 */
export declare function initCommand(ctx: CommandContext): Promise<void>;
//# sourceMappingURL=init.d.ts.map