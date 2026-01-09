/**
 * gitx fetch command - Fetch refs and objects from remote repositories
 */
import type { CommandContext } from '../index';
export interface FetchResult {
    remote: string;
    success: boolean;
    updatedRefs: UpdatedRef[];
    newRefs: string[];
    objectsDownloaded: number;
    stats: FetchStats;
    prunedRefs?: string[];
    tags?: TagInfo[];
    shallow?: boolean;
    deepened?: boolean;
    dryRun?: boolean;
    wouldUpdate?: string[];
    error?: string;
}
export interface FetchStats {
    bytesReceived: number;
    packFiles: number;
}
export interface FetchOptions {
    prune?: boolean;
    tags?: boolean;
    depth?: number;
    deepen?: number;
    unshallow?: boolean;
    dryRun?: boolean;
    verbose?: boolean;
}
export interface RemoteRef {
    sha: string;
    ref: string;
}
export interface Refspec {
    src: string;
    dst?: string;
    force: boolean;
}
export interface UpdatedRef {
    ref: string;
    oldSha: string;
    newSha: string;
    forced?: boolean;
}
export interface TagInfo {
    name: string;
    sha: string;
    annotated?: boolean;
}
/**
 * Fetch from a remote repository
 */
export declare function fetchFromRemote(repoPath: string, remote?: string, options?: FetchOptions): Promise<FetchResult>;
/**
 * Fetch from all configured remotes
 */
export declare function fetchAll(repoPath: string): Promise<FetchResult[]>;
/**
 * Fetch with pruning
 */
export declare function fetchPrune(repoPath: string, remote: string): Promise<FetchResult>;
/**
 * List refs from a remote repository
 */
export declare function listRemoteRefs(repoPath: string, remote: string): Promise<RemoteRef[]>;
/**
 * Update remote tracking branches
 */
export declare function updateRemoteTrackingBranches(repoPath: string, remote: string, refs: RemoteRef[], options?: {
    force?: boolean;
}): Promise<UpdatedRef[]>;
/**
 * Parse a refspec string
 */
export declare function parseRefspec(refspecStr: string): Refspec;
/**
 * Get the URL for a remote
 */
export declare function getRemoteUrl(repoPath: string, remote: string): Promise<string>;
/**
 * CLI command handler for fetch
 */
export declare function fetchCommand(ctx: CommandContext): Promise<void>;
//# sourceMappingURL=fetch.d.ts.map