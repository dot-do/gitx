/**
 * @fileoverview Git Checkout Command
 *
 * This module implements the `gitx checkout` command which handles:
 * - Switching to existing branches
 * - Creating and switching to new branches (-b flag)
 * - Checking out specific files from a commit
 * - Force checkout (--force)
 * - Detached HEAD state
 *
 * @module cli/commands/checkout
 */
import type { CommandContext } from '../index';
/**
 * Options for the checkout command.
 */
export interface CheckoutOptions {
    /** Force checkout, discarding local changes */
    force?: boolean;
    /** Quiet mode - suppress output */
    quiet?: boolean;
    /** Create a new branch and switch to it */
    createBranch?: string;
    /** Create or reset a branch and switch to it */
    forceCreateBranch?: string;
    /** Detach HEAD */
    detach?: boolean;
    /** Merge local modifications */
    merge?: boolean;
    /** Create orphan branch */
    orphan?: string;
}
/**
 * Switch to an existing branch.
 */
export declare function switchBranch(cwd: string, branchName: string, options?: CheckoutOptions): Promise<{
    switched: boolean;
    message: string;
}>;
/**
 * Create a new branch and switch to it.
 */
export declare function createAndSwitch(cwd: string, branchName: string, startPoint?: string, options?: CheckoutOptions): Promise<{
    created: boolean;
    message: string;
}>;
/**
 * Checkout specific files from a commit or HEAD.
 */
export declare function checkoutFiles(cwd: string, ref: string | null, filePaths: string[], options?: CheckoutOptions): Promise<{
    restored: boolean;
    message: string;
}>;
/**
 * Enter detached HEAD state at a specific commit.
 */
export declare function checkoutDetached(cwd: string, ref: string): Promise<{
    detached: boolean;
    message: string;
}>;
/**
 * Execute the checkout command from the CLI.
 */
export declare function checkoutCommand(ctx: CommandContext): Promise<void>;
//# sourceMappingURL=checkout.d.ts.map