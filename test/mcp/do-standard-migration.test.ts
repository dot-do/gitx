/**
 * MCP Migration to DO Standard - RED Phase Tests
 *
 * These tests verify the migration of gitx.do MCP to use the standard
 * Durable Object pattern with inherited search/fetch/do tools.
 *
 * The DO standard pattern provides:
 * - search(): Query commits, files, refs, and objects
 * - fetch(): Retrieve objects by SHA or ref
 * - do(): Execute git command sequences
 *
 * This replaces the current custom MCP tools (git_commit, git_push, etc.)
 * with the three standard DO methods that provide more flexibility.
 *
 * RED PHASE: All tests should FAIL initially because:
 * 1. GitxDO class extending DO base class doesn't exist
 * 2. search/fetch/do methods for git operations not implemented
 * 3. allowedMethods configuration for git operations not implemented
 *
 * @module test/mcp/do-standard-migration
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'

// These imports will fail until the implementation exists
// import { GitxDO, DOBaseClass } from '../../src/mcp/do-standard'
// import { createDOAdapter } from '../../src/mcp/do-adapter'

/**
 * Mock types for the expected DO standard interface
 */
interface DOSearchQuery {
  type: 'commits' | 'files' | 'refs' | 'objects'
  filter?: Record<string, unknown>
  limit?: number
  offset?: number
}

interface DOSearchResult {
  items: unknown[]
  total: number
  hasMore: boolean
}

interface DOFetchRequest {
  ref?: string
  sha?: string
  path?: string
  type?: 'blob' | 'tree' | 'commit' | 'tag'
}

interface DOFetchResult {
  sha: string
  type: string
  data: unknown
  size: number
}

interface DODoRequest {
  code: string
  timeout?: number
}

interface DODoResult {
  success: boolean
  result?: unknown
  error?: string
  logs: string[]
  duration: number
}

/**
 * Expected git operations that should be in allowedMethods
 */
const EXPECTED_GIT_OPERATIONS = [
  'commit',
  'push',
  'pull',
  'branch',
  'checkout',
  'merge',
  'rebase',
  'fetch',
  'clone',
  'status',
  'log',
  'diff',
  'add',
  'reset',
  'tag',
  'stash',
  'cherry-pick',
  'revert',
]

describe('MCP Migration to DO Standard - RED Phase', () => {
  describe('GitxDO class structure', () => {
    it('should have GitxDO class that extends DO base class', async () => {
      // RED: This import will fail - class doesn't exist yet
      const { GitxDO, DOBaseClass } = await import('../../src/mcp/do-standard')

      expect(GitxDO).toBeDefined()
      expect(DOBaseClass).toBeDefined()

      // GitxDO should extend DOBaseClass
      const instance = new GitxDO({} as any)
      expect(instance).toBeInstanceOf(DOBaseClass)
    })

    it('should export GitxDO from main mcp module', async () => {
      // RED: Export doesn't exist yet
      const { GitxDO } = await import('../../src/mcp')

      expect(GitxDO).toBeDefined()
      expect(typeof GitxDO).toBe('function')
    })

    it('should have proper type exports for DO standard interface', async () => {
      // RED: Types don't exist yet
      const {
        DOSearchQuery,
        DOSearchResult,
        DOFetchRequest,
        DOFetchResult,
        DODoRequest,
        DODoResult,
      } = await import('../../src/mcp/do-standard')

      // Type assertions - these will fail if types don't match expected shape
      const searchQuery: DOSearchQuery = { type: 'commits' }
      const searchResult: DOSearchResult = { items: [], total: 0, hasMore: false }
      const fetchRequest: DOFetchRequest = { sha: 'abc123' }
      const fetchResult: DOFetchResult = { sha: 'abc123', type: 'commit', data: {}, size: 100 }
      const doRequest: DODoRequest = { code: 'return 42' }
      const doResult: DODoResult = { success: true, result: 42, logs: [], duration: 10 }

      expect(searchQuery).toBeDefined()
      expect(searchResult).toBeDefined()
      expect(fetchRequest).toBeDefined()
      expect(fetchResult).toBeDefined()
      expect(doRequest).toBeDefined()
      expect(doResult).toBeDefined()
    })
  })

  describe('MCP uses inherited search/fetch/do tools only', () => {
    it('should only expose search, fetch, and do tools via MCP', async () => {
      // RED: DO adapter doesn't exist yet
      const { createDOAdapter } = await import('../../src/mcp/do-adapter')
      const adapter = createDOAdapter()

      await adapter.start()
      const tools = adapter.listTools()

      // Should only have the three standard DO tools
      expect(tools).toHaveLength(3)
      expect(tools.map((t: { name: string }) => t.name).sort()).toEqual(['do', 'fetch', 'search'])

      await adapter.stop()
    })

    it('should NOT expose legacy git_* tools via MCP', async () => {
      // RED: DO adapter doesn't exist yet
      const { createDOAdapter } = await import('../../src/mcp/do-adapter')
      const adapter = createDOAdapter()

      await adapter.start()
      const tools = adapter.listTools()
      const toolNames = tools.map((t: { name: string }) => t.name)

      // Legacy tools should NOT be present
      const legacyTools = [
        'git_status',
        'git_log',
        'git_diff',
        'git_commit',
        'git_branch',
        'git_checkout',
        'git_push',
        'git_pull',
        'git_clone',
        'git_merge',
        'git_add',
        'git_reset',
        'git_fetch',
        'git_tag',
        'git_stash',
      ]

      for (const legacyTool of legacyTools) {
        expect(toolNames).not.toContain(legacyTool)
      }

      await adapter.stop()
    })

    it('should register DO tools with correct schemas', async () => {
      // RED: DO adapter doesn't exist yet
      const { createDOAdapter } = await import('../../src/mcp/do-adapter')
      const adapter = createDOAdapter()

      await adapter.start()
      const tools = adapter.listTools()

      // Verify search tool schema
      const searchTool = tools.find((t: { name: string }) => t.name === 'search')
      expect(searchTool).toBeDefined()
      expect(searchTool.inputSchema.properties).toHaveProperty('type')
      expect(searchTool.inputSchema.properties).toHaveProperty('filter')
      expect(searchTool.inputSchema.properties).toHaveProperty('limit')
      expect(searchTool.inputSchema.required).toContain('type')

      // Verify fetch tool schema
      const fetchTool = tools.find((t: { name: string }) => t.name === 'fetch')
      expect(fetchTool).toBeDefined()
      expect(fetchTool.inputSchema.properties).toHaveProperty('sha')
      expect(fetchTool.inputSchema.properties).toHaveProperty('ref')
      expect(fetchTool.inputSchema.properties).toHaveProperty('path')

      // Verify do tool schema
      const doTool = tools.find((t: { name: string }) => t.name === 'do')
      expect(doTool).toBeDefined()
      expect(doTool.inputSchema.properties).toHaveProperty('code')
      expect(doTool.inputSchema.properties).toHaveProperty('timeout')
      expect(doTool.inputSchema.required).toContain('code')

      await adapter.stop()
    })
  })

  describe('allowedMethods includes git operations', () => {
    it('should have allowedMethods array with all git operations', async () => {
      // RED: GitxDO class doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      expect(instance.allowedMethods).toBeDefined()
      expect(Array.isArray(instance.allowedMethods)).toBe(true)

      // All expected git operations should be allowed
      for (const op of EXPECTED_GIT_OPERATIONS) {
        expect(instance.allowedMethods).toContain(op)
      }
    })

    it('should validate method names against allowedMethods', async () => {
      // RED: GitxDO class doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      // Valid methods should pass validation
      expect(instance.isMethodAllowed('commit')).toBe(true)
      expect(instance.isMethodAllowed('push')).toBe(true)
      expect(instance.isMethodAllowed('merge')).toBe(true)

      // Invalid methods should fail validation
      expect(instance.isMethodAllowed('rm -rf')).toBe(false)
      expect(instance.isMethodAllowed('eval')).toBe(false)
      expect(instance.isMethodAllowed('exec')).toBe(false)
    })

    it('should allow extending allowedMethods via config', async () => {
      // RED: GitxDO class doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')

      const customMethods = ['customOp1', 'customOp2']
      const instance = new GitxDO({
        additionalMethods: customMethods,
      } as any)

      // Custom methods should be allowed in addition to defaults
      expect(instance.isMethodAllowed('customOp1')).toBe(true)
      expect(instance.isMethodAllowed('customOp2')).toBe(true)
      // Default methods should still work
      expect(instance.isMethodAllowed('commit')).toBe(true)
    })

    it('should allow restricting allowedMethods via config', async () => {
      // RED: GitxDO class doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')

      const restrictedMethods = ['status', 'log', 'diff'] // Read-only operations
      const instance = new GitxDO({
        allowedMethods: restrictedMethods,
      } as any)

      // Only restricted methods should be allowed
      expect(instance.isMethodAllowed('status')).toBe(true)
      expect(instance.isMethodAllowed('log')).toBe(true)
      expect(instance.isMethodAllowed('diff')).toBe(true)

      // Write operations should NOT be allowed
      expect(instance.isMethodAllowed('commit')).toBe(false)
      expect(instance.isMethodAllowed('push')).toBe(false)
    })
  })

  describe('search() queries commits, files, and refs', () => {
    it('should search commits by author', async () => {
      // RED: GitxDO search method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.search({
        type: 'commits',
        filter: { author: 'alice@example.com' },
        limit: 10,
      })

      expect(result).toBeDefined()
      expect(result.items).toBeDefined()
      expect(Array.isArray(result.items)).toBe(true)
      expect(typeof result.total).toBe('number')
      expect(typeof result.hasMore).toBe('boolean')
    })

    it('should search commits by date range', async () => {
      // RED: GitxDO search method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.search({
        type: 'commits',
        filter: {
          since: '2024-01-01',
          until: '2024-12-31',
        },
      })

      expect(result).toBeDefined()
      expect(result.items).toBeInstanceOf(Array)
    })

    it('should search commits by message pattern', async () => {
      // RED: GitxDO search method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.search({
        type: 'commits',
        filter: { message: /fix|bug/i },
      })

      expect(result).toBeDefined()
      expect(result.items).toBeInstanceOf(Array)
    })

    it('should search files by path pattern', async () => {
      // RED: GitxDO search method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.search({
        type: 'files',
        filter: { path: '**/*.ts' },
      })

      expect(result).toBeDefined()
      expect(result.items).toBeInstanceOf(Array)
      // Each item should have path and sha
      if (result.items.length > 0) {
        expect(result.items[0]).toHaveProperty('path')
        expect(result.items[0]).toHaveProperty('sha')
      }
    })

    it('should search files by content', async () => {
      // RED: GitxDO search method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.search({
        type: 'files',
        filter: { content: 'TODO' },
      })

      expect(result).toBeDefined()
      expect(result.items).toBeInstanceOf(Array)
    })

    it('should search refs by pattern', async () => {
      // RED: GitxDO search method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.search({
        type: 'refs',
        filter: { pattern: 'refs/heads/*' },
      })

      expect(result).toBeDefined()
      expect(result.items).toBeInstanceOf(Array)
      // Each ref should have name and sha
      if (result.items.length > 0) {
        expect(result.items[0]).toHaveProperty('name')
        expect(result.items[0]).toHaveProperty('sha')
      }
    })

    it('should search refs by type (branches/tags)', async () => {
      // RED: GitxDO search method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const branchResult = await instance.search({
        type: 'refs',
        filter: { refType: 'branch' },
      })

      const tagResult = await instance.search({
        type: 'refs',
        filter: { refType: 'tag' },
      })

      expect(branchResult).toBeDefined()
      expect(tagResult).toBeDefined()
    })

    it('should support pagination with limit and offset', async () => {
      // RED: GitxDO search method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const page1 = await instance.search({
        type: 'commits',
        limit: 10,
        offset: 0,
      })

      const page2 = await instance.search({
        type: 'commits',
        limit: 10,
        offset: 10,
      })

      expect(page1).toBeDefined()
      expect(page2).toBeDefined()
      expect(page1.items.length).toBeLessThanOrEqual(10)
      expect(page2.items.length).toBeLessThanOrEqual(10)
    })

    it('should search objects by type', async () => {
      // RED: GitxDO search method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.search({
        type: 'objects',
        filter: { objectType: 'blob' },
        limit: 5,
      })

      expect(result).toBeDefined()
      expect(result.items).toBeInstanceOf(Array)
    })
  })

  describe('fetch() retrieves object by SHA or ref', () => {
    it('should fetch commit by SHA', async () => {
      // RED: GitxDO fetch method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.fetch({
        sha: 'abc123def456789012345678901234567890abcd',
      })

      expect(result).toBeDefined()
      expect(result.sha).toBeDefined()
      expect(result.type).toBe('commit')
      expect(result.data).toBeDefined()
      expect(typeof result.size).toBe('number')
    })

    it('should fetch commit by ref name', async () => {
      // RED: GitxDO fetch method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.fetch({
        ref: 'refs/heads/main',
      })

      expect(result).toBeDefined()
      expect(result.sha).toBeDefined()
      expect(result.type).toBe('commit')
    })

    it('should fetch commit by short ref (HEAD, main, etc)', async () => {
      // RED: GitxDO fetch method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const headResult = await instance.fetch({ ref: 'HEAD' })
      const mainResult = await instance.fetch({ ref: 'main' })

      expect(headResult).toBeDefined()
      expect(mainResult).toBeDefined()
      expect(headResult.sha).toBeDefined()
      expect(mainResult.sha).toBeDefined()
    })

    it('should fetch blob by path at ref', async () => {
      // RED: GitxDO fetch method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.fetch({
        ref: 'HEAD',
        path: 'src/index.ts',
      })

      expect(result).toBeDefined()
      expect(result.type).toBe('blob')
      expect(result.data).toBeDefined()
    })

    it('should fetch tree by path at ref', async () => {
      // RED: GitxDO fetch method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.fetch({
        ref: 'HEAD',
        path: 'src/',
        type: 'tree',
      })

      expect(result).toBeDefined()
      expect(result.type).toBe('tree')
      expect(Array.isArray(result.data.entries)).toBe(true)
    })

    it('should fetch tag by name', async () => {
      // RED: GitxDO fetch method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.fetch({
        ref: 'v1.0.0',
        type: 'tag',
      })

      expect(result).toBeDefined()
      expect(result.type).toBe('tag')
    })

    it('should return error for non-existent object', async () => {
      // RED: GitxDO fetch method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      await expect(
        instance.fetch({
          sha: '0000000000000000000000000000000000000000',
        })
      ).rejects.toThrow(/not found|does not exist/i)
    })

    it('should support type filtering', async () => {
      // RED: GitxDO fetch method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      // Should succeed when type matches
      const commitResult = await instance.fetch({
        ref: 'HEAD',
        type: 'commit',
      })
      expect(commitResult.type).toBe('commit')

      // Should fail when type doesn't match
      await expect(
        instance.fetch({
          ref: 'HEAD',
          type: 'blob', // HEAD points to commit, not blob
        })
      ).rejects.toThrow(/type mismatch|expected blob/i)
    })
  })

  describe('do() can execute git command sequences', () => {
    it('should execute simple git command', async () => {
      // RED: GitxDO do method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.do({
        code: `
          const status = await git.status()
          return status
        `,
      })

      expect(result.success).toBe(true)
      expect(result.result).toBeDefined()
      expect(result.error).toBeUndefined()
    })

    it('should execute commit sequence', async () => {
      // RED: GitxDO do method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.do({
        code: `
          await git.add({ paths: ['file.txt'] })
          const commit = await git.commit({
            message: 'Add file',
            author: { name: 'Test', email: 'test@test.com' }
          })
          return commit
        `,
      })

      expect(result.success).toBe(true)
      expect(result.result).toBeDefined()
      expect(result.result).toHaveProperty('sha')
    })

    it('should execute branch operations', async () => {
      // RED: GitxDO do method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.do({
        code: `
          const branch = await git.branch({ name: 'feature/test' })
          await git.checkout({ ref: 'feature/test' })
          return { branch, current: await git.currentBranch() }
        `,
      })

      expect(result.success).toBe(true)
      expect(result.result).toHaveProperty('branch')
      expect(result.result).toHaveProperty('current')
    })

    it('should execute merge operations', async () => {
      // RED: GitxDO do method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.do({
        code: `
          const mergeResult = await git.merge({
            source: 'feature/test',
            message: 'Merge feature/test'
          })
          return mergeResult
        `,
      })

      expect(result.success).toBe(true)
      expect(result.result).toBeDefined()
    })

    it('should execute push/pull operations', async () => {
      // RED: GitxDO do method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.do({
        code: `
          await git.fetch({ remote: 'origin' })
          const pullResult = await git.pull({ remote: 'origin', branch: 'main' })
          return pullResult
        `,
      })

      expect(result.success).toBe(true)
      expect(result.result).toBeDefined()
    })

    it('should respect timeout configuration', async () => {
      // RED: GitxDO do method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.do({
        code: `
          // Simulate long-running operation
          while(true) {}
        `,
        timeout: 100,
      })

      expect(result.success).toBe(false)
      expect(result.error).toMatch(/timeout|exceeded|limit/i)
      expect(result.duration).toBeLessThan(500)
    })

    it('should capture console output in logs', async () => {
      // RED: GitxDO do method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.do({
        code: `
          console.log('Starting operation')
          console.log('Operation complete')
          return 'done'
        `,
      })

      expect(result.success).toBe(true)
      expect(result.logs).toContain('Starting operation')
      expect(result.logs).toContain('Operation complete')
    })

    it('should prevent execution of disallowed operations', async () => {
      // RED: GitxDO do method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.do({
        code: `
          // Try to use disallowed operation
          await git.forceDeleteAllRefs()
        `,
      })

      expect(result.success).toBe(false)
      expect(result.error).toMatch(/not allowed|forbidden|permission/i)
    })

    it('should handle errors gracefully', async () => {
      // RED: GitxDO do method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.do({
        code: `
          throw new Error('Test error')
        `,
      })

      expect(result.success).toBe(false)
      expect(result.error).toContain('Test error')
      expect(typeof result.duration).toBe('number')
    })

    it('should track execution duration', async () => {
      // RED: GitxDO do method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.do({
        code: `
          const start = Date.now()
          while (Date.now() - start < 50) {} // Wait 50ms
          return 'done'
        `,
        timeout: 1000,
      })

      expect(result.success).toBe(true)
      expect(result.duration).toBeGreaterThanOrEqual(50)
      expect(result.duration).toBeLessThan(200)
    })

    it('should provide git object in execution context', async () => {
      // RED: GitxDO do method doesn't exist yet
      const { GitxDO } = await import('../../src/mcp/do-standard')
      const instance = new GitxDO({} as any)

      const result = await instance.do({
        code: `
          // git object should be available in context
          return typeof git === 'object' && git !== null
        `,
      })

      expect(result.success).toBe(true)
      expect(result.result).toBe(true)
    })
  })

  describe('DO adapter integration', () => {
    it('should create DO adapter with GitxDO class', async () => {
      // RED: DO adapter doesn't exist yet
      const { createDOAdapter, GitxDO } = await import('../../src/mcp/do-standard')
      const adapter = createDOAdapter(GitxDO)

      expect(adapter).toBeDefined()
      expect(typeof adapter.start).toBe('function')
      expect(typeof adapter.stop).toBe('function')
      expect(typeof adapter.handleRequest).toBe('function')
    })

    it('should handle MCP search request via DO adapter', async () => {
      // RED: DO adapter doesn't exist yet
      const { createDOAdapter, GitxDO } = await import('../../src/mcp/do-standard')
      const adapter = createDOAdapter(GitxDO)
      await adapter.start()

      const response = await adapter.handleRequest({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'search',
          arguments: {
            type: 'commits',
            filter: { author: 'test@test.com' },
            limit: 10,
          },
        },
      })

      expect(response.result).toBeDefined()
      expect(response.error).toBeUndefined()

      await adapter.stop()
    })

    it('should handle MCP fetch request via DO adapter', async () => {
      // RED: DO adapter doesn't exist yet
      const { createDOAdapter, GitxDO } = await import('../../src/mcp/do-standard')
      const adapter = createDOAdapter(GitxDO)
      await adapter.start()

      const response = await adapter.handleRequest({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'fetch',
          arguments: {
            ref: 'HEAD',
          },
        },
      })

      expect(response.result).toBeDefined()
      expect(response.error).toBeUndefined()

      await adapter.stop()
    })

    it('should handle MCP do request via DO adapter', async () => {
      // RED: DO adapter doesn't exist yet
      const { createDOAdapter, GitxDO } = await import('../../src/mcp/do-standard')
      const adapter = createDOAdapter(GitxDO)
      await adapter.start()

      const response = await adapter.handleRequest({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'do',
          arguments: {
            code: 'return await git.status()',
          },
        },
      })

      expect(response.result).toBeDefined()
      expect(response.error).toBeUndefined()

      await adapter.stop()
    })
  })
})
