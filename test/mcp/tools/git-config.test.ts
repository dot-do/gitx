/**
 * git_config MCP Tool Tests - RED Phase
 *
 * TDD RED phase tests for git_config MCP tool.
 * These tests define the expected behavior for reading git configuration values.
 *
 * Required Functionality:
 * - Get config values (local, global, system)
 * - List config entries with filters
 * - Support config scopes
 * - Handle multi-valued configs
 * - Validate config keys
 *
 * These tests should fail until the tool is implemented.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import {
  setRepositoryContext,
  invokeTool,
  getTool,
  RepositoryContext,
} from '../../../src/mcp/tools'

describe('git_config MCP Tool', () => {
  // Mock config stores for different scopes
  let localConfig: Map<string, string[]>
  let globalConfig: Map<string, string[]>
  let systemConfig: Map<string, string[]>

  let mockContext: RepositoryContext

  // Test config values
  const testConfigs = {
    local: {
      'user.name': ['Local User'],
      'user.email': ['local@example.com'],
      'core.repositoryformatversion': ['0'],
      'core.filemode': ['true'],
      'branch.main.remote': ['origin'],
      'branch.main.merge': ['refs/heads/main'],
      'remote.origin.url': ['git@github.com:example/repo.git'],
      'remote.origin.fetch': ['+refs/heads/*:refs/remotes/origin/*'],
    },
    global: {
      'user.name': ['Global User'],
      'user.email': ['global@example.com'],
      'core.editor': ['vim'],
      'core.pager': ['less'],
      'alias.co': ['checkout'],
      'alias.br': ['branch'],
      'alias.ci': ['commit'],
      'alias.st': ['status'],
      'init.defaultBranch': ['main'],
    },
    system: {
      'core.autocrlf': ['input'],
      'core.symlinks': ['true'],
      'http.sslCAInfo': ['/etc/ssl/certs/ca-certificates.crt'],
    },
  }

  // Multi-valued config example
  const multiValueConfigs = {
    'remote.origin.fetch': [
      '+refs/heads/*:refs/remotes/origin/*',
      '+refs/pull/*/head:refs/remotes/origin/pr/*',
    ],
    'url.git@github.com:.insteadOf': [
      'gh:',
      'github:',
      'https://github.com/',
    ],
  }

  beforeEach(() => {
    // Initialize config stores
    localConfig = new Map(Object.entries(testConfigs.local))
    globalConfig = new Map(Object.entries(testConfigs.global))
    systemConfig = new Map(Object.entries(testConfigs.system))

    // Create mock context with config store
    mockContext = {
      objectStore: {
        getObject: async () => null,
        getCommit: async () => null,
        getTree: async () => null,
        getBlob: async () => null,
        storeObject: async () => 'sha',
        hasObject: async () => false,
      },
      refStore: {
        getRef: async () => null,
        setRef: async () => {},
        deleteRef: async () => {},
        listRefs: async () => [],
        getSymbolicRef: async () => 'refs/heads/main',
        setSymbolicRef: async () => {},
        getHead: async () => 'abc123',
      },
      // Config store - provides access to git configuration
      configStore: {
        get: async (key: string, scope?: 'local' | 'global' | 'system') => {
          if (scope === 'local' || !scope) {
            const localVal = localConfig.get(key)
            if (localVal) return localVal[0]
          }
          if (scope === 'global' || !scope) {
            const globalVal = globalConfig.get(key)
            if (globalVal) return globalVal[0]
          }
          if (scope === 'system' || !scope) {
            const systemVal = systemConfig.get(key)
            if (systemVal) return systemVal[0]
          }
          return null
        },
        getAll: async (key: string, scope?: 'local' | 'global' | 'system') => {
          const values: string[] = []
          if (scope === 'local' || !scope) {
            const localVal = localConfig.get(key)
            if (localVal) values.push(...localVal)
          }
          if (scope === 'global' || !scope) {
            const globalVal = globalConfig.get(key)
            if (globalVal) values.push(...globalVal)
          }
          if (scope === 'system' || !scope) {
            const systemVal = systemConfig.get(key)
            if (systemVal) values.push(...systemVal)
          }
          return values
        },
        list: async (scope?: 'local' | 'global' | 'system') => {
          const entries: Array<{ key: string; value: string; scope: string }> = []
          if (scope === 'local' || !scope) {
            for (const [key, values] of localConfig) {
              for (const value of values) {
                entries.push({ key, value, scope: 'local' })
              }
            }
          }
          if (scope === 'global' || !scope) {
            for (const [key, values] of globalConfig) {
              for (const value of values) {
                entries.push({ key, value, scope: 'global' })
              }
            }
          }
          if (scope === 'system' || !scope) {
            for (const [key, values] of systemConfig) {
              for (const value of values) {
                entries.push({ key, value, scope: 'system' })
              }
            }
          }
          return entries
        },
      },
    } as RepositoryContext & { configStore: unknown }

    setRepositoryContext(mockContext)
  })

  // ==========================================================================
  // Tool Definition Tests
  // ==========================================================================
  describe('Tool Definition', () => {
    it('should have git_config tool registered', () => {
      const tool = getTool('git_config')
      expect(tool).toBeDefined()
    })

    it('should have correct tool name', () => {
      const tool = getTool('git_config')
      expect(tool?.name).toBe('git_config')
    })

    it('should have descriptive description', () => {
      const tool = getTool('git_config')
      expect(tool?.description).toBeDefined()
      expect(tool?.description.toLowerCase()).toContain('config')
      expect(tool?.description.length).toBeGreaterThan(20)
    })

    it('should have proper input schema', () => {
      const tool = getTool('git_config')
      expect(tool?.inputSchema).toBeDefined()
      expect(tool?.inputSchema.type).toBe('object')
      expect(tool?.inputSchema.properties).toBeDefined()
    })

    it('should have key parameter in schema', () => {
      const tool = getTool('git_config')
      expect(tool?.inputSchema.properties).toHaveProperty('key')
      expect(tool?.inputSchema.properties?.key?.type).toBe('string')
      expect(tool?.inputSchema.properties?.key?.description).toBeDefined()
    })

    it('should have scope parameter in schema with enum', () => {
      const tool = getTool('git_config')
      expect(tool?.inputSchema.properties).toHaveProperty('scope')
      expect(tool?.inputSchema.properties?.scope?.type).toBe('string')
      expect(tool?.inputSchema.properties?.scope?.enum).toContain('local')
      expect(tool?.inputSchema.properties?.scope?.enum).toContain('global')
      expect(tool?.inputSchema.properties?.scope?.enum).toContain('system')
      expect(tool?.inputSchema.properties?.scope?.enum).toContain('all')
    })

    it('should have list boolean parameter in schema', () => {
      const tool = getTool('git_config')
      expect(tool?.inputSchema.properties).toHaveProperty('list')
      expect(tool?.inputSchema.properties?.list?.type).toBe('boolean')
    })

    it('should have pattern parameter for filtering', () => {
      const tool = getTool('git_config')
      expect(tool?.inputSchema.properties).toHaveProperty('pattern')
      expect(tool?.inputSchema.properties?.pattern?.type).toBe('string')
    })

    it('should have type parameter for value coercion', () => {
      const tool = getTool('git_config')
      expect(tool?.inputSchema.properties).toHaveProperty('type')
      expect(tool?.inputSchema.properties?.type?.type).toBe('string')
      expect(tool?.inputSchema.properties?.type?.enum).toContain('bool')
      expect(tool?.inputSchema.properties?.type?.enum).toContain('int')
      expect(tool?.inputSchema.properties?.type?.enum).toContain('path')
    })

    it('should not require any parameters', () => {
      const tool = getTool('git_config')
      // git_config with no params should list all config
      expect(tool?.inputSchema.required).toBeUndefined()
    })
  })

  // ==========================================================================
  // Get Config Value Tests
  // ==========================================================================
  describe('Get Config Value', () => {
    it('should get a single config value by key', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.name',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('Local User')
    })

    it('should get user.email config value', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.email',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('local@example.com')
    })

    it('should get core.editor from global scope', async () => {
      const result = await invokeTool('git_config', {
        key: 'core.editor',
        scope: 'global',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('vim')
    })

    it('should get system-level config', async () => {
      const result = await invokeTool('git_config', {
        key: 'core.autocrlf',
        scope: 'system',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('input')
    })

    it('should prefer local over global when scope is not specified', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.name',
      })

      expect(result.isError).toBe(false)
      // Local value should take precedence
      expect(result.content[0].text).toContain('Local User')
      expect(result.content[0].text).not.toContain('Global User')
    })

    it('should fall back to global if not in local', async () => {
      const result = await invokeTool('git_config', {
        key: 'core.editor',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('vim')
    })

    it('should return error for non-existent key', async () => {
      const result = await invokeTool('git_config', {
        key: 'nonexistent.key',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|does not exist|no value/i)
    })

    it('should handle dotted section names (e.g., branch.main.remote)', async () => {
      const result = await invokeTool('git_config', {
        key: 'branch.main.remote',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('origin')
    })

    it('should handle remote.*.url pattern', async () => {
      const result = await invokeTool('git_config', {
        key: 'remote.origin.url',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('git@github.com:example/repo.git')
    })
  })

  // ==========================================================================
  // Scope Filtering Tests
  // ==========================================================================
  describe('Scope Filtering', () => {
    it('should only get local config when scope is local', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.name',
        scope: 'local',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('Local User')
    })

    it('should only get global config when scope is global', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.name',
        scope: 'global',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('Global User')
    })

    it('should only get system config when scope is system', async () => {
      const result = await invokeTool('git_config', {
        key: 'core.autocrlf',
        scope: 'system',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('input')
    })

    it('should return error if key not found in specified scope', async () => {
      const result = await invokeTool('git_config', {
        key: 'core.editor',
        scope: 'local',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|does not exist/i)
    })

    it('should get from all scopes when scope is "all"', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.name',
        scope: 'all',
      })

      expect(result.isError).toBe(false)
      // Should show values from both local and global
      expect(result.content[0].text).toContain('Local User')
      expect(result.content[0].text).toContain('Global User')
    })
  })

  // ==========================================================================
  // List Config Tests
  // ==========================================================================
  describe('List Config', () => {
    it('should list all config entries when list is true', async () => {
      const result = await invokeTool('git_config', {
        list: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain entries from all scopes
      expect(text).toContain('user.name')
      expect(text).toContain('user.email')
      expect(text).toContain('core.editor')
    })

    it('should list only local config when scope is local', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        scope: 'local',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('user.name')
      expect(text).toContain('branch.main.remote')
      // Should not contain global-only entries
      expect(text).not.toContain('alias.co')
    })

    it('should list only global config when scope is global', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        scope: 'global',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('alias.co')
      expect(text).toContain('core.editor')
      // Should not contain local-only entries
      expect(text).not.toContain('branch.main.remote')
    })

    it('should list only system config when scope is system', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        scope: 'system',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('core.autocrlf')
      expect(text).toContain('http.sslCAInfo')
    })

    it('should format list output as key=value', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        scope: 'local',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/user\.name=Local User/)
    })

    it('should show all values for multi-valued configs in list', async () => {
      // Add multi-valued config
      localConfig.set('remote.origin.fetch', multiValueConfigs['remote.origin.fetch'])

      const result = await invokeTool('git_config', {
        list: true,
        scope: 'local',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show both fetch refspecs
      expect(text).toContain('+refs/heads/*:refs/remotes/origin/*')
      expect(text).toContain('+refs/pull/*/head:refs/remotes/origin/pr/*')
    })
  })

  // ==========================================================================
  // Pattern Filtering Tests
  // ==========================================================================
  describe('Pattern Filtering', () => {
    it('should filter list by pattern', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        pattern: 'user.*',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('user.name')
      expect(text).toContain('user.email')
      expect(text).not.toContain('core.')
    })

    it('should filter by section name pattern', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        pattern: 'core.*',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('core.')
      expect(text).not.toContain('user.')
    })

    it('should filter by subsection pattern', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        pattern: 'branch.main.*',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('branch.main.remote')
      expect(text).toContain('branch.main.merge')
    })

    it('should filter by alias pattern', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        pattern: 'alias.*',
        scope: 'global',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('alias.co')
      expect(text).toContain('alias.br')
      expect(text).toContain('alias.ci')
      expect(text).toContain('alias.st')
    })

    it('should handle regex pattern', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        pattern: 'remote\\..*\\.url',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('remote.origin.url')
    })

    it('should return empty list when pattern matches nothing', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        pattern: 'nonexistent.*',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should be empty or indicate no matches
      expect(text).toMatch(/^$|no match|0 entries/i)
    })
  })

  // ==========================================================================
  // Multi-valued Config Tests
  // ==========================================================================
  describe('Multi-valued Configs', () => {
    beforeEach(() => {
      // Add multi-valued configs
      localConfig.set('remote.origin.fetch', multiValueConfigs['remote.origin.fetch'])
      globalConfig.set('url.git@github.com:.insteadOf', multiValueConfigs['url.git@github.com:.insteadOf'])
    })

    it('should get first value for multi-valued config by default', async () => {
      const result = await invokeTool('git_config', {
        key: 'remote.origin.fetch',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('+refs/heads/*:refs/remotes/origin/*')
    })

    it('should get all values with get_all option', async () => {
      const result = await invokeTool('git_config', {
        key: 'remote.origin.fetch',
        get_all: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('+refs/heads/*:refs/remotes/origin/*')
      expect(text).toContain('+refs/pull/*/head:refs/remotes/origin/pr/*')
    })

    it('should show each value on separate line when get_all', async () => {
      const result = await invokeTool('git_config', {
        key: 'url.git@github.com:.insteadOf',
        get_all: true,
        scope: 'global',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n')
      expect(lines.length).toBe(3)
      expect(lines).toContain('gh:')
      expect(lines).toContain('github:')
      expect(lines).toContain('https://github.com/')
    })
  })

  // ==========================================================================
  // Type Coercion Tests
  // ==========================================================================
  describe('Type Coercion', () => {
    beforeEach(() => {
      localConfig.set('core.filemode', ['true'])
      localConfig.set('core.bare', ['false'])
      localConfig.set('pack.windowMemory', ['1g'])
      localConfig.set('core.bigFileThreshold', ['512m'])
      localConfig.set('user.signingkey', ['~/.gnupg/key.gpg'])
    })

    it('should return boolean true as "true" with type=bool', async () => {
      const result = await invokeTool('git_config', {
        key: 'core.filemode',
        type: 'bool',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBe('true')
    })

    it('should return boolean false as "false" with type=bool', async () => {
      const result = await invokeTool('git_config', {
        key: 'core.bare',
        type: 'bool',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBe('false')
    })

    it('should parse and display size in bytes with type=int', async () => {
      const result = await invokeTool('git_config', {
        key: 'core.bigFileThreshold',
        type: 'int',
      })

      expect(result.isError).toBe(false)
      // 512m = 512 * 1024 * 1024 = 536870912
      expect(result.content[0].text).toBe('536870912')
    })

    it('should expand ~ in path with type=path', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.signingkey',
        type: 'path',
      })

      expect(result.isError).toBe(false)
      // Should expand ~ to home directory
      expect(result.content[0].text).not.toContain('~')
      expect(result.content[0].text).toContain('.gnupg/key.gpg')
    })

    it('should error for invalid bool value', async () => {
      localConfig.set('test.invalid', ['notabool'])

      const result = await invokeTool('git_config', {
        key: 'test.invalid',
        type: 'bool',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|cannot parse|not a boolean/i)
    })

    it('should error for invalid int value', async () => {
      localConfig.set('test.invalid', ['notanumber'])

      const result = await invokeTool('git_config', {
        key: 'test.invalid',
        type: 'int',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|cannot parse|not a number/i)
    })
  })

  // ==========================================================================
  // Key Validation Tests
  // ==========================================================================
  describe('Key Validation', () => {
    it('should accept valid key format section.name', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.name',
      })

      expect(result.isError).toBe(false)
    })

    it('should accept valid key with subsection', async () => {
      const result = await invokeTool('git_config', {
        key: 'branch.main.remote',
      })

      expect(result.isError).toBe(false)
    })

    it('should accept key with dashes', async () => {
      localConfig.set('http.ssl-verify', ['true'])

      const result = await invokeTool('git_config', {
        key: 'http.ssl-verify',
      })

      expect(result.isError).toBe(false)
    })

    it('should reject key without section', async () => {
      const result = await invokeTool('git_config', {
        key: 'invalidkey',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid key|must contain/i)
    })

    it('should reject empty key', async () => {
      const result = await invokeTool('git_config', {
        key: '',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|empty/i)
    })

    it('should reject key with leading dot', async () => {
      const result = await invokeTool('git_config', {
        key: '.invalid.key',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid key/i)
    })

    it('should reject key with trailing dot', async () => {
      const result = await invokeTool('git_config', {
        key: 'invalid.key.',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid key/i)
    })

    it('should reject key with shell injection characters', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.name; rm -rf /',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })
  })

  // ==========================================================================
  // Error Handling Tests
  // ==========================================================================
  describe('Error Handling', () => {
    it('should return error when repository context not set', async () => {
      setRepositoryContext(null)

      const result = await invokeTool('git_config', {
        key: 'user.name',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/repository context|not available/i)

      // Restore context
      setRepositoryContext(mockContext)
    })

    it('should return error when config store not available', async () => {
      // Remove configStore from context
      const contextWithoutConfig: RepositoryContext = {
        ...mockContext,
      }
      delete (contextWithoutConfig as Record<string, unknown>).configStore
      setRepositoryContext(contextWithoutConfig)

      const result = await invokeTool('git_config', {
        key: 'user.name',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/config.*not available|no config/i)
    })

    it('should handle invalid scope value gracefully', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.name',
        scope: 'invalid' as 'local',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid scope/i)
    })

    it('should handle invalid pattern regex gracefully', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        pattern: '[invalid',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid pattern|regex/i)
    })
  })

  // ==========================================================================
  // Output Formatting Tests
  // ==========================================================================
  describe('Output Formatting', () => {
    it('should output raw value when getting single config', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.name',
      })

      expect(result.isError).toBe(false)
      // Should just be the value, no extra formatting
      expect(result.content[0].text?.trim()).toBe('Local User')
    })

    it('should output key=value format for list', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        scope: 'local',
      })

      expect(result.isError).toBe(false)
      const lines = (result.content[0].text || '').trim().split('\n')
      for (const line of lines) {
        expect(line).toMatch(/^[a-zA-Z0-9._-]+=.+$/)
      }
    })

    it('should sort list output alphabetically', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        scope: 'local',
      })

      expect(result.isError).toBe(false)
      const lines = (result.content[0].text || '').trim().split('\n')
      const sortedLines = [...lines].sort()
      expect(lines).toEqual(sortedLines)
    })

    it('should include scope indicator when scope is "all"', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.name',
        scope: 'all',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should indicate which scope each value comes from
      expect(text).toMatch(/local|global/i)
    })
  })

  // ==========================================================================
  // Default Behavior Tests
  // ==========================================================================
  describe('Default Behavior', () => {
    it('should default to list when no key provided', async () => {
      const result = await invokeTool('git_config', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should list configs when no key is specified
      expect(text).toContain('user.name')
    })

    it('should default to all scopes for list when scope not specified', async () => {
      const result = await invokeTool('git_config', {
        list: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include entries from all scopes
      expect(text).toContain('user.name') // local
      expect(text).toContain('alias.co') // global
      expect(text).toContain('core.autocrlf') // system
    })

    it('should use standard git config precedence (local > global > system)', async () => {
      const result = await invokeTool('git_config', {
        key: 'user.name',
      })

      expect(result.isError).toBe(false)
      // Local should take precedence
      expect(result.content[0].text?.trim()).toBe('Local User')
    })
  })

  // ==========================================================================
  // Special Config Values Tests
  // ==========================================================================
  describe('Special Config Values', () => {
    beforeEach(() => {
      localConfig.set('core.gitProxy', ['proxy-command for kernel.org'])
      localConfig.set('includeIf.gitdir:/work/.path', ['/work/.gitconfig'])
      localConfig.set('url."git@github.com:".insteadOf', ['gh:'])
    })

    it('should handle config with spaces in value', async () => {
      const result = await invokeTool('git_config', {
        key: 'core.gitProxy',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('proxy-command for kernel.org')
    })

    it('should handle conditional includes (includeIf)', async () => {
      const result = await invokeTool('git_config', {
        list: true,
        pattern: 'includeIf.*',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('includeIf')
    })

    it('should handle url insteadOf config', async () => {
      const result = await invokeTool('git_config', {
        key: 'url."git@github.com:".insteadOf',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('gh:')
    })

    it('should handle config with equals in value', async () => {
      localConfig.set('filter.lfs.clean', ['git-lfs clean -- %f'])

      const result = await invokeTool('git_config', {
        key: 'filter.lfs.clean',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('git-lfs clean -- %f')
    })

    it('should handle empty string value', async () => {
      localConfig.set('core.empty', [''])

      const result = await invokeTool('git_config', {
        key: 'core.empty',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text?.trim()).toBe('')
    })
  })

  // ==========================================================================
  // Edge Cases
  // ==========================================================================
  describe('Edge Cases', () => {
    it('should handle very long config values', async () => {
      const longValue = 'a'.repeat(10000)
      localConfig.set('test.longvalue', [longValue])

      const result = await invokeTool('git_config', {
        key: 'test.longvalue',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBe(longValue)
    })

    it('should handle config with unicode characters', async () => {
      localConfig.set('user.name', ['Joh\u00E9 Sm\u00EEth'])

      const result = await invokeTool('git_config', {
        key: 'user.name',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('Johé Smîth')
    })

    it('should handle config keys with numbers', async () => {
      localConfig.set('branch.feature-123.remote', ['origin'])

      const result = await invokeTool('git_config', {
        key: 'branch.feature-123.remote',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toContain('origin')
    })

    it('should handle empty config store', async () => {
      localConfig.clear()
      globalConfig.clear()
      systemConfig.clear()

      const result = await invokeTool('git_config', {
        list: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.trim()).toBe('')
    })

    it('should handle many config entries', async () => {
      // Add many entries
      for (let i = 0; i < 100; i++) {
        localConfig.set(`test.key${i}`, [`value${i}`])
      }

      const result = await invokeTool('git_config', {
        list: true,
        scope: 'local',
      })

      expect(result.isError).toBe(false)
      const lines = (result.content[0].text || '').trim().split('\n')
      expect(lines.length).toBeGreaterThan(100)
    })
  })
})
