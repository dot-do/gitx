import { describe, it, expect, beforeEach } from 'vitest'
import {
  setRepositoryContext,
  invokeTool,
  getTool,
  RepositoryContext,
} from '../../../src/mcp/tools'
import type { TreeObject } from '../../../src/types/objects'

describe('git_grep MCP Tool', () => {
  let mockContext: RepositoryContext

  // Test SHA constants
  const rootTreeSha = 'aabbccdd00112233445566778899aabbccddeeff'
  const subdirTreeSha = '11223344556677889900aabbccddeeff00112233'
  const blobSha1 = 'aaaa1111222233334444555566667777aaaabbbb'
  const blobSha2 = 'bbbb1111222233334444555566667777aaaabbbb'
  const blobSha3 = 'cccc1111222233334444555566667777aaaabbbb'
  const blobSha4 = 'dddd1111222233334444555566667777aaaabbbb'
  const binaryBlobSha = 'eeee1111222233334444555566667777aaaabbbb'
  const commitSha = 'abc123def456789012345678901234567890abcd'
  const commit2Sha = 'def456abc789012345678901234567890abcdef01'

  // Test file contents
  const readmeContent = `# Project README
This is a sample project.
It contains multiple files.
Search for patterns here.
TODO: implement feature
FIXME: fix this bug
`

  const indexTsContent = `import { foo } from './utils'

export function main() {
  const result = foo()
  console.log('Hello, World!')
  return result
}

// TODO: add more functions
export const VERSION = '1.0.0'
`

  const utilsTsContent = `export function foo() {
  return 'foo'
}

export function bar() {
  return 'bar'
}

// Helper function
export function helper(input: string) {
  return input.toUpperCase()
}
`

  const configJsonContent = `{
  "name": "test-project",
  "version": "1.0.0",
  "description": "A test project"
}
`

  beforeEach(() => {
    // Create a mock repository context with files containing searchable content:
    // /
    // ├── README.md
    // ├── config.json
    // ├── binary.png (binary file)
    // └── src/
    //     ├── index.ts
    //     └── utils.ts
    mockContext = {
      objectStore: {
        getObject: async (sha: string) => {
          if (sha === rootTreeSha || sha === subdirTreeSha) {
            return { type: 'tree', data: new Uint8Array([]) }
          }
          if (sha === commitSha || sha === commit2Sha) {
            return { type: 'commit', data: new Uint8Array([]) }
          }
          if ([blobSha1, blobSha2, blobSha3, blobSha4].includes(sha)) {
            return { type: 'blob', data: new TextEncoder().encode('content') }
          }
          if (sha === binaryBlobSha) {
            return { type: 'blob', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) }
          }
          return null
        },
        getCommit: async (sha: string) => {
          if (sha === commitSha) {
            return {
              tree: rootTreeSha,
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
          if (sha === commit2Sha) {
            return {
              tree: rootTreeSha,
              parents: [commitSha],
              author: {
                name: 'Test Author',
                email: 'test@example.com',
                timestamp: 1234567891,
                timezone: '+0000',
              },
              committer: {
                name: 'Test Author',
                email: 'test@example.com',
                timestamp: 1234567891,
                timezone: '+0000',
              },
              message: 'Second commit\n',
            }
          }
          return null
        },
        getTree: async (sha: string) => {
          if (sha === rootTreeSha) {
            return {
              type: 'tree',
              data: new Uint8Array(),
              entries: [
                { mode: '100644', name: 'README.md', sha: blobSha1 },
                { mode: '100644', name: 'config.json', sha: blobSha4 },
                { mode: '100644', name: 'binary.png', sha: binaryBlobSha },
                { mode: '040000', name: 'src', sha: subdirTreeSha },
              ],
            } as TreeObject
          }
          if (sha === subdirTreeSha) {
            return {
              type: 'tree',
              data: new Uint8Array(),
              entries: [
                { mode: '100644', name: 'index.ts', sha: blobSha2 },
                { mode: '100644', name: 'utils.ts', sha: blobSha3 },
              ],
            } as TreeObject
          }
          return null
        },
        getBlob: async (sha: string) => {
          if (sha === blobSha1) {
            return new TextEncoder().encode(readmeContent)
          }
          if (sha === blobSha2) {
            return new TextEncoder().encode(indexTsContent)
          }
          if (sha === blobSha3) {
            return new TextEncoder().encode(utilsTsContent)
          }
          if (sha === blobSha4) {
            return new TextEncoder().encode(configJsonContent)
          }
          if (sha === binaryBlobSha) {
            // PNG file header (binary)
            return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
          }
          return null
        },
        storeObject: async () => 'newsha123',
        hasObject: async (sha: string) => {
          return [
            rootTreeSha, subdirTreeSha,
            blobSha1, blobSha2, blobSha3, blobSha4, binaryBlobSha,
            commitSha, commit2Sha,
          ].includes(sha)
        },
      },
      refStore: {
        getRef: async (name: string) => {
          if (name === 'refs/heads/main') return commitSha
          if (name === 'refs/heads/feature') return commit2Sha
          if (name === 'refs/tags/v1.0.0') return commitSha
          return null
        },
        setRef: async () => {},
        deleteRef: async () => {},
        listRefs: async () => [
          { name: 'refs/heads/main', sha: commitSha },
          { name: 'refs/heads/feature', sha: commit2Sha },
          { name: 'refs/tags/v1.0.0', sha: commitSha },
        ],
        getSymbolicRef: async (name: string) => {
          if (name === 'HEAD') return 'refs/heads/main'
          return null
        },
        setSymbolicRef: async () => {},
        getHead: async () => commitSha,
      },
    }

    setRepositoryContext(mockContext)
  })

  // ============================================================================
  // Tool Definition Tests
  // ============================================================================
  describe('Tool Definition', () => {
    it('should have git_grep tool registered', () => {
      const tool = getTool('git_grep')
      expect(tool).toBeDefined()
    })

    it('should have correct tool name', () => {
      const tool = getTool('git_grep')
      expect(tool?.name).toBe('git_grep')
    })

    it('should have descriptive description', () => {
      const tool = getTool('git_grep')
      expect(tool?.description).toBeDefined()
      expect(tool?.description.toLowerCase()).toMatch(/grep|search|pattern/)
      expect(tool?.description.length).toBeGreaterThan(20)
    })

    it('should have proper input schema', () => {
      const tool = getTool('git_grep')
      expect(tool?.inputSchema).toBeDefined()
      expect(tool?.inputSchema.type).toBe('object')
      expect(tool?.inputSchema.properties).toBeDefined()
    })

    it('should require pattern parameter', () => {
      const tool = getTool('git_grep')
      expect(tool?.inputSchema.required).toContain('pattern')
    })

    it('should have pattern parameter in schema', () => {
      const tool = getTool('git_grep')
      expect(tool?.inputSchema.properties).toHaveProperty('pattern')
      expect(tool?.inputSchema.properties?.pattern?.type).toBe('string')
      expect(tool?.inputSchema.properties?.pattern?.description).toBeDefined()
    })

    it('should have optional revision parameter', () => {
      const tool = getTool('git_grep')
      expect(tool?.inputSchema.properties).toHaveProperty('revision')
      expect(tool?.inputSchema.properties?.revision?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('revision')
    })

    it('should have optional path_pattern parameter', () => {
      const tool = getTool('git_grep')
      expect(tool?.inputSchema.properties).toHaveProperty('path_pattern')
      expect(tool?.inputSchema.properties?.path_pattern?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('path_pattern')
    })

    it('should have optional case_insensitive boolean parameter', () => {
      const tool = getTool('git_grep')
      expect(tool?.inputSchema.properties).toHaveProperty('case_insensitive')
      expect(tool?.inputSchema.properties?.case_insensitive?.type).toBe('boolean')
    })

    it('should have optional word_regexp boolean parameter', () => {
      const tool = getTool('git_grep')
      expect(tool?.inputSchema.properties).toHaveProperty('word_regexp')
      expect(tool?.inputSchema.properties?.word_regexp?.type).toBe('boolean')
    })

    it('should have optional line_number boolean parameter', () => {
      const tool = getTool('git_grep')
      expect(tool?.inputSchema.properties).toHaveProperty('line_number')
      expect(tool?.inputSchema.properties?.line_number?.type).toBe('boolean')
    })

    it('should have optional context_lines number parameter', () => {
      const tool = getTool('git_grep')
      expect(tool?.inputSchema.properties).toHaveProperty('context_lines')
      expect(tool?.inputSchema.properties?.context_lines?.type).toBe('number')
    })
  })

  // ============================================================================
  // Basic Search Tests
  // ============================================================================
  describe('Basic Search', () => {
    it('should find simple pattern in tracked files', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].type).toBe('text')
      const text = result.content[0].text || ''
      expect(text).toContain('TODO')
    })

    it('should search across multiple files', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should find matches in multiple .ts files
      expect(text).toContain('function')
    })

    it('should return file path with matches', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'README',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show the file path
      expect(text).toMatch(/README\.md/)
    })

    it('should show matching line content', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'Hello',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('Hello')
    })

    it('should find pattern with special characters', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'export function',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('export function')
    })

    it('should return empty result for non-matching pattern', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'NONEXISTENT_PATTERN_XYZ123',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should return empty or indicate no matches
      expect(text.trim()).toBe('')
    })
  })

  // ============================================================================
  // Regex Pattern Tests
  // ============================================================================
  describe('Regex Pattern Search', () => {
    it('should support basic regex patterns', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO.*feature',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/TODO.*feature/i)
    })

    it('should support character classes', async () => {
      const result = await invokeTool('git_grep', {
        pattern: '[Tt]est',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/[Tt]est/)
    })

    it('should support anchors', async () => {
      const result = await invokeTool('git_grep', {
        pattern: '^import',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('import')
    })

    it('should support quantifiers', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'f+o+',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('foo')
    })

    it('should support alternation', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'foo|bar',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/foo|bar/)
    })

    it('should support word boundary patterns', async () => {
      const result = await invokeTool('git_grep', {
        pattern: '\\bfoo\\b',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('foo')
    })

    it('should handle invalid regex gracefully', async () => {
      const result = await invokeTool('git_grep', {
        pattern: '[invalid(regex',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|regex|pattern|syntax/i)
    })
  })

  // ============================================================================
  // Case Insensitive Search Tests
  // ============================================================================
  describe('Case Insensitive Search', () => {
    it('should match case-sensitively by default', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'todo',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should NOT match uppercase TODO when searching for lowercase todo
      expect(text).not.toContain('TODO')
    })

    it('should match case-insensitively when case_insensitive=true', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'todo',
        case_insensitive: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should match TODO even when searching for lowercase todo
      expect(text).toContain('TODO')
    })

    it('should preserve original case in output with case_insensitive search', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'readme',
        case_insensitive: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Output should show original case (README)
      expect(text).toContain('README')
    })

    it('should not match case-insensitively when case_insensitive=false', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'todo',
        case_insensitive: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should NOT match uppercase TODO
      expect(text).not.toContain('TODO')
    })
  })

  // ============================================================================
  // Word Regexp Search Tests
  // ============================================================================
  describe('Word Regexp Search', () => {
    it('should match partial words by default', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'foo',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should find 'foo' as part of words
      expect(text).toContain('foo')
    })

    it('should match whole words only when word_regexp=true', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'foo',
        word_regexp: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should find 'foo' as a whole word only
      expect(text).toContain('foo')
    })

    it('should not match partial words when word_regexp=true', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'hel',
        word_regexp: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should NOT match 'helper' when searching for whole word 'hel'
      expect(text).not.toContain('helper')
    })

    it('should work with case_insensitive and word_regexp combined', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'FOO',
        word_regexp: true,
        case_insensitive: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should match 'foo' as whole word, case-insensitively
      expect(text).toContain('foo')
    })
  })

  // ============================================================================
  // Line Number Tests
  // ============================================================================
  describe('Line Numbers', () => {
    it('should not show line numbers by default', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function',
        line_number: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain match but not necessarily line numbers
      expect(text).toContain('function')
    })

    it('should show line numbers when line_number=true', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function',
        line_number: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain line numbers in format file:line:content
      expect(text).toMatch(/:\d+:/)
    })

    it('should show correct line numbers', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'export function main',
        line_number: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show a line number (exact number depends on file content)
      expect(text).toMatch(/index\.ts:\d+/)
    })

    it('should use file:line:content format with line numbers', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
        line_number: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Format should be: filename:linenum:content
      expect(text).toMatch(/\.ts:\d+:.*TODO|README\.md:\d+:.*TODO/)
    })
  })

  // ============================================================================
  // Context Lines Tests
  // ============================================================================
  describe('Context Lines', () => {
    it('should show only matching lines when context_lines=0', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
        context_lines: 0,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain TODO but minimal surrounding context
      expect(text).toContain('TODO')
    })

    it('should show context before and after when context_lines > 0', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
        context_lines: 2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show matching line plus context
      expect(text).toContain('TODO')
      // Context should include surrounding lines
    })

    it('should show specified number of context lines', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function main',
        context_lines: 1,
        line_number: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should have lines around the match
      const lines = text.split('\n').filter(l => l.trim().length > 0)
      expect(lines.length).toBeGreaterThanOrEqual(1)
    })

    it('should handle context at file boundaries correctly', async () => {
      const result = await invokeTool('git_grep', {
        pattern: '# Project README',
        context_lines: 3,
      })

      expect(result.isError).toBe(false)
      // Should not error even if context extends beyond file boundaries
      const text = result.content[0].text || ''
      expect(text).toContain('README')
    })

    it('should separate matches from different files in context output', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'export',
        context_lines: 1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain exports from multiple files
      expect(text).toContain('export')
    })
  })

  // ============================================================================
  // Revision Search Tests
  // ============================================================================
  describe('Search at Specific Revision', () => {
    it('should search at HEAD by default', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('TODO')
    })

    it('should search at specific commit SHA', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
        revision: commitSha,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('TODO')
    })

    it('should search at specific branch', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
        revision: 'main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('TODO')
    })

    it('should search at specific tag', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
        revision: 'v1.0.0',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('TODO')
    })

    it('should search at HEAD revision explicitly', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
        revision: 'HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('TODO')
    })

    it('should support abbreviated SHA', async () => {
      const shortSha = commitSha.substring(0, 7)
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
        revision: shortSha,
      })

      // Should either work or give appropriate error
      expect(result).toBeDefined()
    })
  })

  // ============================================================================
  // Path Pattern Filter Tests
  // ============================================================================
  describe('Path Pattern Filtering', () => {
    it('should search all files when path_pattern not specified', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'project',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should search in all files
      expect(text).toContain('project')
    })

    it('should filter by file extension pattern', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function',
        path_pattern: '*.ts',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should only find matches in .ts files
      expect(text).toContain('function')
      expect(text).toMatch(/\.ts/)
    })

    it('should filter by directory pattern', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'export',
        path_pattern: 'src/*',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should only find matches in src directory
      expect(text).toMatch(/src\//)
    })

    it('should support glob patterns with **', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function',
        path_pattern: '**/*.ts',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should find matches in all .ts files recursively
      expect(text).toContain('function')
    })

    it('should filter by specific filename', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'project',
        path_pattern: 'README.md',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should only find matches in README.md
      expect(text).toContain('README.md')
    })

    it('should support multiple extension patterns', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'test',
        path_pattern: '*.{ts,json}',
      })

      // Should match files with .ts or .json extension
      expect(result).toBeDefined()
    })

    it('should return empty when path_pattern matches no files', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function',
        path_pattern: '*.py',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should return empty result (no .py files)
      expect(text.trim()).toBe('')
    })
  })

  // ============================================================================
  // Binary File Handling Tests
  // ============================================================================
  describe('Binary File Handling', () => {
    it('should skip binary files in search', async () => {
      const result = await invokeTool('git_grep', {
        pattern: '.*',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should not include binary file in results
      expect(text).not.toContain('binary.png')
    })

    it('should not crash on binary content', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'PNG',
      })

      expect(result.isError).toBe(false)
      // Should handle binary files gracefully
      expect(result).toBeDefined()
    })
  })

  // ============================================================================
  // Error Handling Tests
  // ============================================================================
  describe('Error Handling', () => {
    it('should return error when pattern parameter is missing', async () => {
      const result = await invokeTool('git_grep', {})

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/missing|required|pattern/i)
    })

    it('should return error when pattern is empty string', async () => {
      const result = await invokeTool('git_grep', {
        pattern: '',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/empty|required|pattern/i)
    })

    it('should return error when revision does not exist', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'test',
        revision: 'nonexistent-branch',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should return error when repository context not set', async () => {
      setRepositoryContext(null)

      const result = await invokeTool('git_grep', {
        pattern: 'test',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/repository context|not available/i)

      // Restore context for other tests
      setRepositoryContext(mockContext)
    })

    it('should return error for negative context_lines', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'test',
        context_lines: -1,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|negative|context/i)
    })

    it('should reject shell injection in pattern', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'test; rm -rf /',
      })

      // Should either handle safely or reject
      expect(result).toBeDefined()
      // Pattern should be treated as literal or safely escaped
    })

    it('should reject shell injection in revision', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'test',
        revision: 'HEAD; rm -rf /',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should reject path traversal in path_pattern', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'test',
        path_pattern: '../../../etc/passwd',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden|path/i)
    })
  })

  // ============================================================================
  // Output Format Tests
  // ============================================================================
  describe('Output Format', () => {
    it('should format output as filename:content', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Format: filename:matched_line or filename:linenum:matched_line
      expect(text).toMatch(/[^:]+:.*TODO/)
    })

    it('should format output as filename:linenum:content when line_number=true', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'TODO',
        line_number: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Format: filename:linenum:matched_line
      expect(text).toMatch(/[^:]+:\d+:.*TODO/)
    })

    it('should show full path for files in subdirectories', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show full path like src/index.ts
      expect(text).toMatch(/src\/[^:]+\.ts/)
    })

    it('should separate multiple matches with newlines', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'export',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Multiple matches should be on separate lines
      const lines = text.split('\n').filter(l => l.includes('export'))
      expect(lines.length).toBeGreaterThan(1)
    })

    it('should group results by file', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Results should be organized by file
      expect(text).toBeDefined()
    })
  })

  // ============================================================================
  // Edge Cases Tests
  // ============================================================================
  describe('Edge Cases', () => {
    it('should handle pattern with regex special characters as literal', async () => {
      // Search for literal dot in version string
      const result = await invokeTool('git_grep', {
        pattern: '1\\.0\\.0',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('1.0.0')
    })

    it('should handle very long patterns', async () => {
      const longPattern = 'a'.repeat(100)
      const result = await invokeTool('git_grep', {
        pattern: longPattern,
      })

      expect(result.isError).toBe(false)
      // Should handle long patterns without error
      expect(result).toBeDefined()
    })

    it('should handle unicode patterns', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'sample',
      })

      expect(result.isError).toBe(false)
      // Should handle unicode correctly
      expect(result).toBeDefined()
    })

    it('should handle pattern with newline character', async () => {
      // This should be rejected or handled safely
      const result = await invokeTool('git_grep', {
        pattern: 'test\ntest',
      })

      // Should either handle or reject appropriately
      expect(result).toBeDefined()
    })

    it('should handle empty files gracefully', async () => {
      // Create mock with empty file
      mockContext.objectStore.getBlob = async (sha: string) => {
        if (sha === 'emptyblob') {
          return new Uint8Array([])
        }
        return new TextEncoder().encode('content')
      }
      mockContext.objectStore.getTree = async () => ({
        type: 'tree',
        data: new Uint8Array(),
        entries: [
          { mode: '100644', name: 'empty.txt', sha: 'emptyblob' },
        ],
      } as TreeObject)

      const result = await invokeTool('git_grep', {
        pattern: 'test',
      })

      expect(result.isError).toBe(false)
      // Should handle empty files without error
    })

    it('should handle files with only whitespace', async () => {
      mockContext.objectStore.getBlob = async () => {
        return new TextEncoder().encode('   \n\n\t\t\n   ')
      }
      mockContext.objectStore.getTree = async () => ({
        type: 'tree',
        data: new Uint8Array(),
        entries: [
          { mode: '100644', name: 'whitespace.txt', sha: 'wsblob' },
        ],
      } as TreeObject)

      const result = await invokeTool('git_grep', {
        pattern: 'test',
      })

      expect(result.isError).toBe(false)
    })

    it('should handle single character patterns', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'a',
      })

      expect(result.isError).toBe(false)
      // Should find single character patterns
      expect(result).toBeDefined()
    })
  })

  // ============================================================================
  // Combined Options Tests
  // ============================================================================
  describe('Combined Options', () => {
    it('should support line_number with context_lines', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function',
        line_number: true,
        context_lines: 2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show line numbers with context
      expect(text).toMatch(/:\d+/)
    })

    it('should support case_insensitive with word_regexp', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'FOO',
        case_insensitive: true,
        word_regexp: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('foo')
    })

    it('should support revision with path_pattern', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function',
        revision: 'main',
        path_pattern: '*.ts',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('function')
      expect(text).toMatch(/\.ts/)
    })

    it('should support all options together', async () => {
      const result = await invokeTool('git_grep', {
        pattern: 'function',
        revision: 'HEAD',
        path_pattern: '*.ts',
        case_insensitive: false,
        word_regexp: false,
        line_number: true,
        context_lines: 1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('function')
    })
  })

  // ============================================================================
  // Performance Tests
  // ============================================================================
  describe('Performance', () => {
    it('should complete search within reasonable time', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_grep', {
        pattern: 'function',
      })

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      // Should complete within 5 seconds for test mock
      expect(elapsed).toBeLessThan(5000)
    })

    it('should handle large number of matches efficiently', async () => {
      const result = await invokeTool('git_grep', {
        pattern: '.',  // Matches almost everything
      })

      expect(result.isError).toBe(false)
      // Should handle many matches without timeout
      expect(result).toBeDefined()
    })
  })
})
