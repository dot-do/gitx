/**
 * @fileoverview Object Store Proxy for Sandbox Execution
 *
 * Provides controlled access to the git object store within sandboxed code.
 *
 * @see SandboxObjectStore in types/interfaces.ts for the consolidated interface
 */
import type { SandboxObjectStore } from '../../types/interfaces';
/**
 * Minimal interface for the object store operations needed by the proxy.
 * This is a subset of the full ObjectStore interface from types/storage.ts.
 *
 * @see SandboxObjectStore in types/interfaces.ts for the consolidated interface
 * @deprecated Use SandboxObjectStore from types/interfaces.ts instead
 */
interface ObjectStoreInterface extends SandboxObjectStore {
}
export interface ObjectStoreAccess {
    getProxy(): ObjectStoreProxy;
    getObject(sha: string): Promise<{
        type: string;
        data: Uint8Array;
    } | null>;
    putObject(type: string, data: Uint8Array): Promise<string>;
    listObjects(options?: {
        type?: string;
        limit?: number;
    }): Promise<string[]>;
}
export declare class ObjectStoreProxy {
    private objectStore;
    constructor(objectStore: ObjectStoreInterface);
    getObject(sha: string): Promise<{
        type: string;
        data: Uint8Array;
    } | null>;
    putObject(type: string, data: Uint8Array): Promise<string>;
    listObjects(options?: {
        type?: string;
        limit?: number;
    }): Promise<string[]>;
}
export declare function createObjectStoreAccess(objectStore: ObjectStoreInterface): ObjectStoreAccess;
export {};
//# sourceMappingURL=object-store-proxy.d.ts.map