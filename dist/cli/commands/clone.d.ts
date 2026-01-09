/**
 * gitx clone command - Clone a repository into a new directory
 *
 * RED phase stub - exports types and function stubs to make tests run.
 * Implementation pending GREEN phase.
 */
import type { CommandContext } from '../index';
export interface CloneResult {
    success: boolean;
    path: string;
    objectsReceived?: number;
    branch?: string;
    remoteName?: string;
    shallow?: boolean;
    depth?: number;
    bare?: boolean;
    mirror?: boolean;
    refs?: string[];
    singleBranch?: boolean;
    checkedOut?: boolean;
    submodulesInitialized?: boolean;
    jobs?: number;
    partial?: boolean;
    filter?: string;
}
export interface CloneOptions {
    branch?: string;
    depth?: number;
    bare?: boolean;
    mirror?: boolean;
    origin?: string;
    recursive?: boolean;
    singleBranch?: boolean;
    noCheckout?: boolean;
    jobs?: number;
    filter?: string;
    quiet?: boolean;
    verbose?: boolean;
}
export interface ParsedUrl {
    protocol: string;
    host?: string;
    port?: number;
    owner?: string;
    repo?: string;
    path?: string;
    user?: string;
}
/**
 * Clone a repository from URL to destination
 * @throws Not implemented yet
 */
export declare function cloneRepository(url: string, destination: string, options?: CloneOptions): Promise<CloneResult>;
/**
 * Clone a repository with shallow depth
 * @throws Not implemented yet
 */
export declare function cloneShallow(url: string, destination: string, depth: number): Promise<CloneResult>;
/**
 * Clone a repository as bare
 * @throws Not implemented yet
 */
export declare function cloneBare(url: string, destination: string): Promise<CloneResult>;
/**
 * Clone a repository as mirror
 * @throws Not implemented yet
 */
export declare function cloneMirror(url: string, destination: string): Promise<CloneResult>;
/**
 * Parse a clone URL into components
 * @throws Not implemented yet
 */
export declare function parseCloneUrl(url: string): ParsedUrl;
/**
 * Get the default directory name from a URL
 * @throws Not implemented yet
 */
export declare function getDefaultDirectory(url: string): string;
/**
 * CLI command handler for clone
 * @throws Not implemented yet
 */
export declare function cloneCommand(ctx: CommandContext): Promise<void>;
//# sourceMappingURL=clone.d.ts.map