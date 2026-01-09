/**
 * git_ls_files MCP Tool Tests
 *
 * RED phase tests for git_ls_files tool that lists files in the index/working tree.
 * These tests verify proper listing of:
 * 1. Cached/staged files (in index)
 * 2. Modified files (tracked but modified)
 * 3. Untracked files (not in index)
 * 4. Ignored files (matching .gitignore)
 * 5. File status information and stage numbers
 *
 * The git_ls_files tool should provide functionality similar to `git ls-files`
 * with support for various flags to control what files are shown.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import {
  setRepositoryContext,
  invokeTool,
  getTool,
  RepositoryContext,
} from '../../../src/mcp/tools'

describe('git_ls_files MCP Tool', () => {
  let mockContext: RepositoryContext

  // Test SHA constants
  const blobSha1 = 'aaaa1111222233334444555566667777aaaabbbb'
  const blobSha2 = 'bbbb1111222233334444555566667777aaaabbbb'
  const blobSha3 = 'cccc1111222233334444555566667777aaaabbbb'
  const blobSha4 = 'dddd1111222233334444555566667777aaaabbbb'
  const blobSha5 = 'eeee1111222233334444555566667777aaaabbbb'
  const executableBlobSha = 'ffff1111222233334444555566667777aaaabbbb'
  const symlinkBlobSha = '00001111222233334444555566667777aaaabbbb'
  const modifiedBlobSha = '11112222333344445555666677778888aaaabbbb'
  const treeSha = 'tree0000000000000000000000000000000000000'
  const commitSha = 'abc123def456789012345678901234567890abcd'

  beforeEach(() => {
    // Create a mock repository context with index and working directory
    // Index contents:
    // - README.md (regular file)
    // - package.json (regular file)
    // - run.sh (executable)
    // - link (symlink)
    // - src/index.ts (regular file in subdirectory)
    // - src/utils.ts (regular file in subdirectory)
    // - src/lib/helper.ts (deeply nested file)
    //
    // Working directory additions:
    // - untracked.txt (not in index)
    // - temp/debug.log (untracked in subdirectory)
    //
    // Modified in working directory:
    // - package.json (content differs from index)
    //
    // Deleted from working directory:
    // - src/utils.ts (in index but not in workdir)
    mockContext = {
      objectStore: {
        getObject: async (sha: string) => {
          if ([blobSha1, blobSha2, blobSha3, blobSha4, blobSha5, executableBlobSha, symlinkBlobSha, modifiedBlobSha].includes(sha)) {
            return { type: 'blob', data: new TextEncoder().encode('file content') }
          }
          if (sha === commitSha) {
            return { type: 'commit', data: new Uint8Array([]) }
          }
          return null
        },
        getCommit: async (sha: string) => {
          if (sha === commitSha) {
            return {
              tree: treeSha,
              parents: [],
              author: {
                name: 'Test Author',
                email: 'test@example.com',
                timestamp: 1234567890,
                timezone: '+0000',
              },
              committer: {
                name: 'Test Author',
                email: 'test@example.com',
                timestamp: 1234567890,
                timezone: '+0000',
              },
              message: 'Initial commit\n',
            }
          }
          return null
        },
        getTree: async () => null,
        getBlob: async (sha: string) => {
          if ([blobSha1, blobSha2, blobSha3, blobSha4, blobSha5, executableBlobSha].includes(sha)) {
            return new TextEncoder().encode('file content')
          }
          if (sha === symlinkBlobSha) {
            return new TextEncoder().encode('../target')
          }
          if (sha === modifiedBlobSha) {
            return new TextEncoder().encode('modified content')
          }
          return null
        },
        storeObject: async () => 'newsha123',
        hasObject: async (sha: string) => {
          return [
            blobSha1, blobSha2, blobSha3, blobSha4, blobSha5,
            executableBlobSha, symlinkBlobSha, modifiedBlobSha,
            commitSha, treeSha,
          ].includes(sha)
        },
      },
      refStore: {
        getRef: async (name: string) => {
          if (name === 'refs/heads/main') return commitSha
          return null
        },
        setRef: async () => {},
        deleteRef: async () => {},
        listRefs: async () => [
          { name: 'refs/heads/main', sha: commitSha },
        ],
        getSymbolicRef: async (name: string) => {
          if (name === 'HEAD') return 'refs/heads/main'
          return null
        },
        setSymbolicRef: async () => {},
        getHead: async () => commitSha,
      },
      index: {
        getEntries: async () => [
          { path: 'README.md', mode: '100644', sha: blobSha1, stage: 0 },
          { path: 'package.json', mode: '100644', sha: blobSha2, stage: 0 },
          { path: 'run.sh', mode: '100755', sha: executableBlobSha, stage: 0 },
          { path: 'link', mode: '120000', sha: symlinkBlobSha, stage: 0 },
          { path: 'src/index.ts', mode: '100644', sha: blobSha3, stage: 0 },
          { path: 'src/utils.ts', mode: '100644', sha: blobSha4, stage: 0 },
          { path: 'src/lib/helper.ts', mode: '100644', sha: blobSha5, stage: 0 },
        ],
      },
      workdir: {
        getFiles: async () => [
          { path: 'README.md', mode: '100644', sha: blobSha1 },
          { path: 'package.json', mode: '100644', sha: modifiedBlobSha }, // Modified
          { path: 'run.sh', mode: '100755', sha: executableBlobSha },
          { path: 'link', mode: '120000', sha: symlinkBlobSha },
          { path: 'src/index.ts', mode: '100644', sha: blobSha3 },
          // src/utils.ts is deleted from workdir
          { path: 'src/lib/helper.ts', mode: '100644', sha: blobSha5 },
          // Untracked files
          { path: 'untracked.txt', mode: '100644', sha: 'untracked00000000000000000000000000' },
          { path: 'temp/debug.log', mode: '100644', sha: 'debuglog00000000000000000000000000' },
        ],
      },
      gitignore: {
        isIgnored: async (path: string) => {
          // Simulate .gitignore patterns:
          // node_modules/
          // *.log
          // .env
          if (path.startsWith('node_modules/') || path === 'node_modules') return true
          if (path.endsWith('.log')) return true
          if (path === '.env') return true
          return false
        },
      },
    }

    setRepositoryContext(mockContext)
  })

  // ============================================================================
  // Tool Definition Tests
  // ============================================================================
  describe('Tool definition', () => {
    it('should have git_ls_files tool registered', () => {
      const tool = getTool('git_ls_files')
      expect(tool).toBeDefined()
      expect(tool?.name).toBe('git_ls_files')
    })

    it('should have correct description', () => {
      const tool = getTool('git_ls_files')
      expect(tool?.description).toBeDefined()
      expect(tool?.description.toLowerCase()).toContain('files')
      expect(tool?.description.toLowerCase()).toMatch(/index|list|tracked/)
    })

    it('should have correct input schema type', () => {
      const tool = getTool('git_ls_files')
      expect(tool?.inputSchema.type).toBe('object')
      expect(tool?.inputSchema.properties).toBeDefined()
    })

    it('should have optional path_pattern parameter', () => {
      const tool = getTool('git_ls_files')
      expect(tool?.inputSchema.properties).toHaveProperty('path_pattern')
      expect(tool?.inputSchema.properties?.path_pattern?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('path_pattern')
    })

    it('should have optional show_cached boolean parameter', () => {
      const tool = getTool('git_ls_files')
      expect(tool?.inputSchema.properties).toHaveProperty('show_cached')
      expect(tool?.inputSchema.properties?.show_cached?.type).toBe('boolean')
    })

    it('should have optional show_modified boolean parameter', () => {
      const tool = getTool('git_ls_files')
      expect(tool?.inputSchema.properties).toHaveProperty('show_modified')
      expect(tool?.inputSchema.properties?.show_modified?.type).toBe('boolean')
    })

    it('should have optional show_others boolean parameter', () => {
      const tool = getTool('git_ls_files')
      expect(tool?.inputSchema.properties).toHaveProperty('show_others')
      expect(tool?.inputSchema.properties?.show_others?.type).toBe('boolean')
    })

    it('should have optional show_ignored boolean parameter', () => {
      const tool = getTool('git_ls_files')
      expect(tool?.inputSchema.properties).toHaveProperty('show_ignored')
      expect(tool?.inputSchema.properties?.show_ignored?.type).toBe('boolean')
    })

    it('should have optional show_stage boolean parameter', () => {
      const tool = getTool('git_ls_files')
      expect(tool?.inputSchema.properties).toHaveProperty('show_stage')
      expect(tool?.inputSchema.properties?.show_stage?.type).toBe('boolean')
    })
  })

  // ============================================================================
  // Default Behavior Tests (Cached Files)
  // ============================================================================
  describe('Default behavior (cached files)', () => {
    it('should list all cached/staged files by default', async () => {
      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(false)
      expect(result.content[0].type).toBe('text')
      const text = result.content[0].text || ''
      // Should list all files in the index
      expect(text).toContain('README.md')
      expect(text).toContain('package.json')
      expect(text).toContain('run.sh')
      expect(text).toContain('link')
      expect(text).toContain('src/index.ts')
      expect(text).toContain('src/utils.ts')
      expect(text).toContain('src/lib/helper.ts')
    })

    it('should list files in sorted order', async () => {
      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      const filenames = lines.map(line => line.trim())

      // Check that files are sorted
      const sorted = [...filenames].sort()
      expect(filenames).toEqual(sorted)
    })

    it('should not show untracked files by default', async () => {
      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).not.toContain('untracked.txt')
      expect(text).not.toContain('temp/debug.log')
    })

    it('should show full paths for nested files', async () => {
      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('src/index.ts')
      expect(text).toContain('src/lib/helper.ts')
    })
  })

  // ============================================================================
  // Cached Files Tests (-c flag)
  // ============================================================================
  describe('Cached files (show_cached)', () => {
    it('should list cached files with show_cached=true', async () => {
      const result = await invokeTool('git_ls_files', {
        show_cached: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('README.md')
      expect(text).toContain('package.json')
      expect(text).toContain('src/index.ts')
    })

    it('should show all index entries regardless of working tree state', async () => {
      const result = await invokeTool('git_ls_files', {
        show_cached: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // src/utils.ts is in index but deleted from workdir - should still show
      expect(text).toContain('src/utils.ts')
    })
  })

  // ============================================================================
  // Modified Files Tests (-m flag)
  // ============================================================================
  describe('Modified files (show_modified)', () => {
    it('should list modified files with show_modified=true', async () => {
      const result = await invokeTool('git_ls_files', {
        show_modified: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // package.json is modified (different SHA in workdir)
      expect(text).toContain('package.json')
    })

    it('should list deleted files with show_modified=true', async () => {
      const result = await invokeTool('git_ls_files', {
        show_modified: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // src/utils.ts is deleted from workdir but in index
      expect(text).toContain('src/utils.ts')
    })

    it('should not list unmodified files with show_modified=true', async () => {
      const result = await invokeTool('git_ls_files', {
        show_modified: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // README.md has same SHA in index and workdir
      expect(text).not.toContain('README.md')
      expect(text).not.toContain('src/index.ts')
    })

    it('should only show modified when show_modified=true without show_cached', async () => {
      const result = await invokeTool('git_ls_files', {
        show_modified: true,
        show_cached: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should only show modified/deleted files
      expect(text).toContain('package.json')
      expect(text).toContain('src/utils.ts')
      expect(text).not.toContain('README.md')
    })
  })

  // ============================================================================
  // Untracked Files Tests (-o flag)
  // ============================================================================
  describe('Untracked files (show_others)', () => {
    it('should list untracked files with show_others=true', async () => {
      const result = await invokeTool('git_ls_files', {
        show_others: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('untracked.txt')
    })

    it('should list untracked files in subdirectories', async () => {
      const result = await invokeTool('git_ls_files', {
        show_others: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('temp/debug.log')
    })

    it('should not list tracked files with show_others=true only', async () => {
      const result = await invokeTool('git_ls_files', {
        show_others: true,
        show_cached: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).not.toContain('README.md')
      expect(text).not.toContain('package.json')
    })

    it('should exclude ignored files from show_others by default', async () => {
      const result = await invokeTool('git_ls_files', {
        show_others: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // temp/debug.log matches *.log pattern and should be ignored
      expect(text).not.toContain('node_modules')
    })
  })

  // ============================================================================
  // Ignored Files Tests (-i flag)
  // ============================================================================
  describe('Ignored files (show_ignored)', () => {
    it('should list ignored files with show_ignored=true', async () => {
      // Add ignored files to workdir for this test
      mockContext.workdir = {
        getFiles: async () => [
          ...await mockContext.workdir!.getFiles(),
          { path: 'node_modules/package/index.js', mode: '100644', sha: 'ignored0000000000000000000000000000' },
          { path: '.env', mode: '100644', sha: 'dotenv000000000000000000000000000000' },
        ],
      }
      setRepositoryContext(mockContext)

      const result = await invokeTool('git_ls_files', {
        show_ignored: true,
        show_others: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('node_modules/package/index.js')
      expect(text).toContain('.env')
      // temp/debug.log matches *.log pattern
      expect(text).toContain('temp/debug.log')
    })

    it('should only show ignored files when show_ignored=true', async () => {
      mockContext.workdir = {
        getFiles: async () => [
          ...await mockContext.workdir!.getFiles(),
          { path: 'node_modules/package/index.js', mode: '100644', sha: 'ignored0000000000000000000000000000' },
        ],
      }
      setRepositoryContext(mockContext)

      const result = await invokeTool('git_ls_files', {
        show_ignored: true,
        show_others: true,
        show_cached: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include ignored files
      expect(text).toContain('node_modules')
      // Should not include tracked files
      expect(text).not.toContain('README.md')
    })
  })

  // ============================================================================
  // Stage Information Tests (-s flag)
  // ============================================================================
  describe('Stage information (show_stage)', () => {
    it('should show stage information with show_stage=true', async () => {
      const result = await invokeTool('git_ls_files', {
        show_stage: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Output should include mode, SHA, stage number, and filename
      // Format: <mode> <sha> <stage> <path>
      expect(text).toMatch(/100644\s+[a-f0-9]{40}\s+0\s+README\.md/)
    })

    it('should show file mode in stage output', async () => {
      const result = await invokeTool('git_ls_files', {
        show_stage: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Regular files
      expect(text).toMatch(/100644/)
      // Executable
      expect(text).toMatch(/100755/)
      // Symlink
      expect(text).toMatch(/120000/)
    })

    it('should show SHA in stage output', async () => {
      const result = await invokeTool('git_ls_files', {
        show_stage: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(blobSha1)
      expect(text).toContain(blobSha2)
    })

    it('should show stage number (0 for normal entries)', async () => {
      const result = await invokeTool('git_ls_files', {
        show_stage: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // All normal entries should have stage 0
      const lines = text.trim().split('\n')
      for (const line of lines) {
        expect(line).toMatch(/\s+0\s+/)
      }
    })

    it('should show merge conflict stages (1, 2, 3)', async () => {
      // Create a context with merge conflict entries
      const conflictContext: RepositoryContext = {
        ...mockContext,
        index: {
          getEntries: async () => [
            { path: 'README.md', mode: '100644', sha: blobSha1, stage: 0 },
            // Merge conflict: base, ours, theirs
            { path: 'conflict.txt', mode: '100644', sha: 'base0000000000000000000000000000000000', stage: 1 },
            { path: 'conflict.txt', mode: '100644', sha: 'ours0000000000000000000000000000000000', stage: 2 },
            { path: 'conflict.txt', mode: '100644', sha: 'thrs0000000000000000000000000000000000', stage: 3 },
          ],
        },
      }
      setRepositoryContext(conflictContext)

      const result = await invokeTool('git_ls_files', {
        show_stage: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show all three conflict stages
      expect(text).toMatch(/1\s+conflict\.txt/)
      expect(text).toMatch(/2\s+conflict\.txt/)
      expect(text).toMatch(/3\s+conflict\.txt/)
    })
  })

  // ============================================================================
  // Path Pattern Filtering Tests
  // ============================================================================
  describe('Path pattern filtering', () => {
    it('should filter files by exact path', async () => {
      const result = await invokeTool('git_ls_files', {
        path_pattern: 'README.md',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('README.md')
      expect(text).not.toContain('package.json')
      expect(text).not.toContain('src/')
    })

    it('should filter files by directory path', async () => {
      const result = await invokeTool('git_ls_files', {
        path_pattern: 'src/',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('src/index.ts')
      expect(text).toContain('src/utils.ts')
      expect(text).toContain('src/lib/helper.ts')
      expect(text).not.toContain('README.md')
    })

    it('should filter files by glob pattern with wildcard', async () => {
      const result = await invokeTool('git_ls_files', {
        path_pattern: '*.ts',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should not match nested .ts files with simple *.ts
      // (git ls-files behavior)
      expect(text).not.toContain('README.md')
      expect(text).not.toContain('package.json')
    })

    it('should filter files by glob pattern with double wildcard', async () => {
      const result = await invokeTool('git_ls_files', {
        path_pattern: '**/*.ts',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('src/index.ts')
      expect(text).toContain('src/utils.ts')
      expect(text).toContain('src/lib/helper.ts')
      expect(text).not.toContain('README.md')
    })

    it('should filter files by extension glob', async () => {
      const result = await invokeTool('git_ls_files', {
        path_pattern: '*.json',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('package.json')
      expect(text).not.toContain('README.md')
      expect(text).not.toContain('.ts')
    })

    it('should support multiple path patterns', async () => {
      const result = await invokeTool('git_ls_files', {
        path_pattern: 'README.md src/index.ts',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('README.md')
      expect(text).toContain('src/index.ts')
      expect(text).not.toContain('package.json')
    })
  })

  // ============================================================================
  // Combined Flags Tests
  // ============================================================================
  describe('Combined flags', () => {
    it('should support show_cached + show_modified', async () => {
      const result = await invokeTool('git_ls_files', {
        show_cached: true,
        show_modified: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show all cached files
      expect(text).toContain('README.md')
      // And modified files should be indicated
      expect(text).toContain('package.json')
    })

    it('should support show_cached + show_others', async () => {
      const result = await invokeTool('git_ls_files', {
        show_cached: true,
        show_others: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show cached files
      expect(text).toContain('README.md')
      // And untracked files
      expect(text).toContain('untracked.txt')
    })

    it('should support show_others + show_ignored', async () => {
      mockContext.workdir = {
        getFiles: async () => [
          ...await mockContext.workdir!.getFiles(),
          { path: 'node_modules/package/index.js', mode: '100644', sha: 'ignored0000000000000000000000000000' },
        ],
      }
      setRepositoryContext(mockContext)

      const result = await invokeTool('git_ls_files', {
        show_others: true,
        show_ignored: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show untracked
      expect(text).toContain('untracked.txt')
      // And ignored
      expect(text).toContain('node_modules')
    })

    it('should support show_stage + path_pattern', async () => {
      const result = await invokeTool('git_ls_files', {
        show_stage: true,
        path_pattern: 'src/',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show stage info only for src/ files
      expect(text).toMatch(/100644\s+[a-f0-9]{40}\s+0\s+src\/index\.ts/)
      expect(text).not.toContain('README.md')
    })

    it('should support all flags together', async () => {
      const result = await invokeTool('git_ls_files', {
        show_cached: true,
        show_modified: true,
        show_others: true,
        show_stage: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show a comprehensive listing
      expect(text).toContain('README.md')
      expect(text).toContain('package.json')
      expect(text).toContain('untracked.txt')
      // With stage info
      expect(text).toMatch(/[0-9]{6}/)
    })
  })

  // ============================================================================
  // Output Format Tests
  // ============================================================================
  describe('Output format', () => {
    it('should output one file per line in default mode', async () => {
      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      // Each line should be a single file path
      expect(lines.length).toBe(7) // All index entries
    })

    it('should format stage output correctly', async () => {
      const result = await invokeTool('git_ls_files', {
        show_stage: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Format should be: <mode> <sha> <stage> <path>
      const lines = text.trim().split('\n')
      for (const line of lines) {
        expect(line).toMatch(/^[0-9]{6}\s+[a-f0-9]{40}\s+[0-3]\s+\S+$/)
      }
    })

    it('should handle empty result gracefully', async () => {
      const result = await invokeTool('git_ls_files', {
        path_pattern: 'nonexistent-file.xyz',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.trim()).toBe('')
    })
  })

  // ============================================================================
  // Special File Types Tests
  // ============================================================================
  describe('Special file types', () => {
    it('should list executable files', async () => {
      const result = await invokeTool('git_ls_files', {
        show_stage: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/100755.*run\.sh/)
    })

    it('should list symbolic links', async () => {
      const result = await invokeTool('git_ls_files', {
        show_stage: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/120000.*link/)
    })

    it('should list submodules (gitlinks)', async () => {
      // Add a submodule to index
      const submoduleContext: RepositoryContext = {
        ...mockContext,
        index: {
          getEntries: async () => [
            ...await mockContext.index!.getEntries(),
            { path: 'vendor/lib', mode: '160000', sha: 'submod00000000000000000000000000000000', stage: 0 },
          ],
        },
      }
      setRepositoryContext(submoduleContext)

      const result = await invokeTool('git_ls_files', {
        show_stage: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/160000.*vendor\/lib/)
    })
  })

  // ============================================================================
  // Error Handling Tests
  // ============================================================================
  describe('Error handling', () => {
    it('should return error when repository context is not set', async () => {
      setRepositoryContext(null)

      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/repository context|not available/i)
    })

    it('should handle missing index gracefully', async () => {
      const noIndexContext: RepositoryContext = {
        objectStore: mockContext.objectStore,
        refStore: mockContext.refStore,
        // No index
      }
      setRepositoryContext(noIndexContext)

      const result = await invokeTool('git_ls_files', {})

      // Should either return empty or appropriate error
      expect(result).toBeDefined()
      expect(result.content).toBeDefined()
    })

    it('should handle missing workdir gracefully for show_modified', async () => {
      const noWorkdirContext: RepositoryContext = {
        objectStore: mockContext.objectStore,
        refStore: mockContext.refStore,
        index: mockContext.index,
        // No workdir
      }
      setRepositoryContext(noWorkdirContext)

      const result = await invokeTool('git_ls_files', {
        show_modified: true,
      })

      // Should either return empty or appropriate error
      expect(result).toBeDefined()
      expect(result.content).toBeDefined()
    })

    it('should reject path traversal in path_pattern', async () => {
      const result = await invokeTool('git_ls_files', {
        path_pattern: '../../../etc/passwd',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden|path/i)
    })

    it('should reject shell metacharacters in path_pattern', async () => {
      const result = await invokeTool('git_ls_files', {
        path_pattern: 'file`whoami`',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })
  })

  // ============================================================================
  // Edge Cases Tests
  // ============================================================================
  describe('Edge cases', () => {
    it('should handle empty index', async () => {
      const emptyContext: RepositoryContext = {
        ...mockContext,
        index: {
          getEntries: async () => [],
        },
      }
      setRepositoryContext(emptyContext)

      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.trim()).toBe('')
    })

    it('should handle files with spaces in names', async () => {
      const spaceContext: RepositoryContext = {
        ...mockContext,
        index: {
          getEntries: async () => [
            { path: 'file with spaces.txt', mode: '100644', sha: blobSha1, stage: 0 },
            { path: 'path/to/another file.md', mode: '100644', sha: blobSha2, stage: 0 },
          ],
        },
      }
      setRepositoryContext(spaceContext)

      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('file with spaces.txt')
      expect(text).toContain('path/to/another file.md')
    })

    it('should handle files with special characters in names', async () => {
      const specialContext: RepositoryContext = {
        ...mockContext,
        index: {
          getEntries: async () => [
            { path: 'file-with_underscore.txt', mode: '100644', sha: blobSha1, stage: 0 },
            { path: 'file.multiple.dots.txt', mode: '100644', sha: blobSha2, stage: 0 },
          ],
        },
      }
      setRepositoryContext(specialContext)

      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('file-with_underscore.txt')
      expect(text).toContain('file.multiple.dots.txt')
    })

    it('should handle deeply nested paths', async () => {
      const deepContext: RepositoryContext = {
        ...mockContext,
        index: {
          getEntries: async () => [
            { path: 'a/b/c/d/e/f/g/h/deep-file.txt', mode: '100644', sha: blobSha1, stage: 0 },
          ],
        },
      }
      setRepositoryContext(deepContext)

      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('a/b/c/d/e/f/g/h/deep-file.txt')
    })

    it('should handle large number of files', async () => {
      // Create 1000 index entries
      const entries = Array.from({ length: 1000 }, (_, i) => ({
        path: `file${String(i).padStart(4, '0')}.txt`,
        mode: '100644',
        sha: blobSha1,
        stage: 0,
      }))

      const largeContext: RepositoryContext = {
        ...mockContext,
        index: {
          getEntries: async () => entries,
        },
      }
      setRepositoryContext(largeContext)

      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n')
      expect(lines.length).toBe(1000)
    })

    it('should handle binary file names (UTF-8)', async () => {
      const unicodeContext: RepositoryContext = {
        ...mockContext,
        index: {
          getEntries: async () => [
            { path: 'file-with-emoji-\u{1F600}.txt', mode: '100644', sha: blobSha1, stage: 0 },
            { path: 'japanese-\u65E5\u672C\u8A9E.txt', mode: '100644', sha: blobSha2, stage: 0 },
          ],
        },
      }
      setRepositoryContext(unicodeContext)

      const result = await invokeTool('git_ls_files', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('file-with-emoji')
      expect(text).toContain('japanese')
    })
  })

  // ============================================================================
  // Deleted Files Tests (-d flag)
  // ============================================================================
  describe('Deleted files (show_deleted)', () => {
    it('should list deleted files with show_deleted=true', async () => {
      const result = await invokeTool('git_ls_files', {
        show_deleted: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // src/utils.ts is in index but not in workdir
      expect(text).toContain('src/utils.ts')
    })

    it('should only show deleted files with show_deleted=true', async () => {
      const result = await invokeTool('git_ls_files', {
        show_deleted: true,
        show_cached: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should only show deleted file
      expect(text).toContain('src/utils.ts')
      // Should not show existing files
      expect(text).not.toContain('README.md')
    })
  })

  // ============================================================================
  // Unmerged Files Tests (-u flag)
  // ============================================================================
  describe('Unmerged files (show_unmerged)', () => {
    it('should list unmerged files with show_unmerged=true', async () => {
      // Create a context with merge conflict entries
      const conflictContext: RepositoryContext = {
        ...mockContext,
        index: {
          getEntries: async () => [
            { path: 'README.md', mode: '100644', sha: blobSha1, stage: 0 },
            // Merge conflict entries
            { path: 'conflict.txt', mode: '100644', sha: 'base0000000000000000000000000000000000', stage: 1 },
            { path: 'conflict.txt', mode: '100644', sha: 'ours0000000000000000000000000000000000', stage: 2 },
            { path: 'conflict.txt', mode: '100644', sha: 'thrs0000000000000000000000000000000000', stage: 3 },
          ],
        },
      }
      setRepositoryContext(conflictContext)

      const result = await invokeTool('git_ls_files', {
        show_unmerged: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('conflict.txt')
    })

    it('should only show unmerged files with show_unmerged=true', async () => {
      const conflictContext: RepositoryContext = {
        ...mockContext,
        index: {
          getEntries: async () => [
            { path: 'README.md', mode: '100644', sha: blobSha1, stage: 0 },
            { path: 'conflict.txt', mode: '100644', sha: 'base0000000000000000000000000000000000', stage: 1 },
            { path: 'conflict.txt', mode: '100644', sha: 'ours0000000000000000000000000000000000', stage: 2 },
            { path: 'conflict.txt', mode: '100644', sha: 'thrs0000000000000000000000000000000000', stage: 3 },
          ],
        },
      }
      setRepositoryContext(conflictContext)

      const result = await invokeTool('git_ls_files', {
        show_unmerged: true,
        show_cached: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('conflict.txt')
      // Should not show merged files
      expect(text).not.toContain('README.md')
    })
  })

  // ============================================================================
  // Exclude Standard Patterns Tests (--exclude-standard)
  // ============================================================================
  describe('Exclude standard patterns', () => {
    it('should respect .gitignore patterns when exclude_standard=true', async () => {
      mockContext.workdir = {
        getFiles: async () => [
          { path: 'untracked.txt', mode: '100644', sha: 'untracked00000000000000000000000000' },
          { path: 'node_modules/pkg/index.js', mode: '100644', sha: 'ignored0000000000000000000000000000' },
          { path: 'debug.log', mode: '100644', sha: 'logfile0000000000000000000000000000' },
        ],
      }
      setRepositoryContext(mockContext)

      const result = await invokeTool('git_ls_files', {
        show_others: true,
        exclude_standard: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show untracked but not ignored
      expect(text).toContain('untracked.txt')
      expect(text).not.toContain('node_modules')
      expect(text).not.toContain('debug.log')
    })
  })
})
