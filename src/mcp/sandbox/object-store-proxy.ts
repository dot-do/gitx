/**
 * @fileoverview Object Store Proxy for Sandbox Execution
 *
 * Provides controlled access to the git object store within sandboxed code.
 *
 * @see SandboxObjectStore in types/interfaces.ts for the consolidated interface
 */

import type { SandboxObjectStore } from '../../types/interfaces'

/**
 * Minimal interface for the object store operations needed by the proxy.
 * This is a subset of the full ObjectStore interface from types/storage.ts.
 *
 * @see SandboxObjectStore in types/interfaces.ts for the consolidated interface
 * @deprecated Use SandboxObjectStore from types/interfaces.ts instead
 */
interface ObjectStoreInterface extends SandboxObjectStore {}

export interface ObjectStoreAccess {
  getProxy(): ObjectStoreProxy
  getObject(sha: string): Promise<{ type: string; data: Uint8Array } | null>
  putObject(type: string, data: Uint8Array): Promise<string>
  listObjects(options?: { type?: string; limit?: number }): Promise<string[]>
}

export class ObjectStoreProxy {
  constructor(private objectStore: ObjectStoreInterface) {}

  async getObject(sha: string): Promise<{ type: string; data: Uint8Array } | null> {
    return this.objectStore.getObject(sha)
  }

  async putObject(type: string, data: Uint8Array): Promise<string> {
    return this.objectStore.putObject(type, data)
  }

  async listObjects(options?: { type?: string; limit?: number }): Promise<string[]> {
    return this.objectStore.listObjects(options)
  }
}

export function createObjectStoreAccess(objectStore: ObjectStoreInterface): ObjectStoreAccess {
  const proxy = new ObjectStoreProxy(objectStore)
  return {
    getProxy: () => proxy,
    getObject: (sha: string) => proxy.getObject(sha),
    putObject: (type: string, data: Uint8Array) => proxy.putObject(type, data),
    listObjects: (options?: { type?: string; limit?: number }) => proxy.listObjects(options),
  }
}
