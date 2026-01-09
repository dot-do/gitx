import { describe, it, expect, beforeEach } from 'vitest'
import {
  setRepositoryContext,
  invokeTool,
  getTool,
  RepositoryContext,
} from '../../../src/mcp/tools'
import type { CommitObject } from '../../../src/types/objects'

describe('git_shortlog MCP Tool', () => {
  let mockContext: RepositoryContext

  // Test fixtures - commit SHAs (must be valid hex: 0-9, a-f only)
  const testCommitSha1 = 'aaa1234567890123456789012345678901234567' // oldest
  const testCommitSha2 = 'bbb2345678901234567890123456789012345678'
  const testCommitSha3 = 'ccc3456789012345678901234567890123456789'
  const testCommitSha4 = 'ddd4567890123456789012345678901234567890'
  const testCommitSha5 = 'eee5678901234567890123456789012345678901' // HEAD/newest
  const testCommitSha6 = 'fff6789012345678901234567890123456789012' // merge commit
  const testTreeSha = 'aab1234567890123456789012345678901234567'

  // Mock commits for shortlog testing
  const mockCommit1: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [],
    author: {
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672531200, // 2023-01-01 00:00:00 UTC
      timezone: '+0000',
    },
    committer: {
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672531200,
      timezone: '+0000',
    },
    message: 'Initial commit',
  }

  const mockCommit2: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha1],
    author: {
      name: 'Bob Builder',
      email: 'bob@example.com',
      timestamp: 1672617600, // 2023-01-02 00:00:00 UTC
      timezone: '-0500',
    },
    committer: {
      name: 'Bob Builder',
      email: 'bob@example.com',
      timestamp: 1672617600,
      timezone: '-0500',
    },
    message: 'Add feature X',
  }

  const mockCommit3: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha2],
    author: {
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672704000, // 2023-01-03 00:00:00 UTC
      timezone: '+0000',
    },
    committer: {
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672704000,
      timezone: '+0000',
    },
    message: 'Fix bug in feature X',
  }

  const mockCommit4: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha3],
    author: {
      name: 'Carol Coder',
      email: 'carol@example.com',
      timestamp: 1672790400, // 2023-01-04 00:00:00 UTC
      timezone: '+0530',
    },
    committer: {
      name: 'Carol Coder',
      email: 'carol@example.com',
      timestamp: 1672790400,
      timezone: '+0530',
    },
    message: 'Update documentation',
  }

  const mockCommit5: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha4],
    author: {
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672876800, // 2023-01-05 00:00:00 UTC
      timezone: '+0000',
    },
    committer: {
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672876800,
      timezone: '+0000',
    },
    message: 'Add tests for feature X',
  }

  // Merge commit
  const mockCommit6: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha5, testCommitSha2], // merge commit with 2 parents
    author: {
      name: 'Bob Builder',
      email: 'bob@example.com',
      timestamp: 1672963200, // 2023-01-06 00:00:00 UTC
      timezone: '-0500',
    },
    committer: {
      name: 'Bob Builder',
      email: 'bob@example.com',
      timestamp: 1672963200,
      timezone: '-0500',
    },
    message: 'Merge branch feature into main',
  }

  beforeEach(() => {
    // Create a mock repository context for testing
    mockContext = {
      objectStore: {
        getObject: async (sha: string) => {
          return null
        },
        getCommit: async (sha: string) => {
          if (sha === testCommitSha1) return mockCommit1
          if (sha === testCommitSha2) return mockCommit2
          if (sha === testCommitSha3) return mockCommit3
          if (sha === testCommitSha4) return mockCommit4
          if (sha === testCommitSha5) return mockCommit5
          if (sha === testCommitSha6) return mockCommit6
          return null
        },
        getTree: async (sha: string) => {
          if (sha === testTreeSha) {
            return {
              type: 'tree',
              data: new Uint8Array(),
              entries: [
                {
                  mode: '100644',
                  name: 'README.md',
                  sha: 'blobsha123456789012345678901234567890abc',
                },
              ],
            }
          }
          return null
        },
        getBlob: async (sha: string) => {
          return null
        },
        storeObject: async (type: string, data: Uint8Array) => {
          return 'newsha1234567890123456789012345678901234'
        },
        hasObject: async (sha: string) => {
          return [
            testCommitSha1,
            testCommitSha2,
            testCommitSha3,
            testCommitSha4,
            testCommitSha5,
            testCommitSha6,
            testTreeSha,
          ].includes(sha)
        },
      },
      refStore: {
        getRef: async (name: string) => {
          if (name === 'refs/heads/main') return testCommitSha6
          if (name === 'refs/heads/feature') return testCommitSha3
          if (name === 'refs/tags/v1.0.0') return testCommitSha1
          if (name === 'refs/tags/v2.0.0') return testCommitSha5
          return null
        },
        setRef: async () => {},
        deleteRef: async () => {},
        listRefs: async () => {
          return [
            { name: 'refs/heads/main', sha: testCommitSha6 },
            { name: 'refs/heads/feature', sha: testCommitSha3 },
            { name: 'refs/tags/v1.0.0', sha: testCommitSha1 },
            { name: 'refs/tags/v2.0.0', sha: testCommitSha5 },
          ]
        },
        getSymbolicRef: async (name: string) => {
          if (name === 'HEAD') return 'refs/heads/main'
          return null
        },
        setSymbolicRef: async () => {},
        getHead: async () => testCommitSha6,
      },
    }

    setRepositoryContext(mockContext)
  })

  describe('Tool Definition', () => {
    it('should have git_shortlog tool registered', () => {
      const tool = getTool('git_shortlog')
      expect(tool).toBeDefined()
    })

    it('should have correct tool name', () => {
      const tool = getTool('git_shortlog')
      expect(tool?.name).toBe('git_shortlog')
    })

    it('should have descriptive description', () => {
      const tool = getTool('git_shortlog')
      expect(tool?.description).toBeDefined()
      expect(tool?.description.toLowerCase()).toMatch(/shortlog|summarize|author/)
      expect(tool?.description.length).toBeGreaterThan(20)
    })

    it('should have proper input schema', () => {
      const tool = getTool('git_shortlog')
      expect(tool?.inputSchema).toBeDefined()
      expect(tool?.inputSchema.type).toBe('object')
      expect(tool?.inputSchema.properties).toBeDefined()
    })

    it('should have optional revision_range parameter', () => {
      const tool = getTool('git_shortlog')
      expect(tool?.inputSchema.properties).toHaveProperty('revision_range')
      expect(tool?.inputSchema.properties?.revision_range?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('revision_range')
    })

    it('should have optional since parameter', () => {
      const tool = getTool('git_shortlog')
      expect(tool?.inputSchema.properties).toHaveProperty('since')
      expect(tool?.inputSchema.properties?.since?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('since')
    })

    it('should have optional until parameter', () => {
      const tool = getTool('git_shortlog')
      expect(tool?.inputSchema.properties).toHaveProperty('until')
      expect(tool?.inputSchema.properties?.until?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('until')
    })

    it('should have optional numbered boolean parameter', () => {
      const tool = getTool('git_shortlog')
      expect(tool?.inputSchema.properties).toHaveProperty('numbered')
      expect(tool?.inputSchema.properties?.numbered?.type).toBe('boolean')
      expect(tool?.inputSchema.required).not.toContain('numbered')
    })

    it('should have optional summary boolean parameter', () => {
      const tool = getTool('git_shortlog')
      expect(tool?.inputSchema.properties).toHaveProperty('summary')
      expect(tool?.inputSchema.properties?.summary?.type).toBe('boolean')
      expect(tool?.inputSchema.required).not.toContain('summary')
    })

    it('should have optional email boolean parameter', () => {
      const tool = getTool('git_shortlog')
      expect(tool?.inputSchema.properties).toHaveProperty('email')
      expect(tool?.inputSchema.properties?.email?.type).toBe('boolean')
      expect(tool?.inputSchema.required).not.toContain('email')
    })

    it('should have optional no_merges boolean parameter', () => {
      const tool = getTool('git_shortlog')
      expect(tool?.inputSchema.properties).toHaveProperty('no_merges')
      expect(tool?.inputSchema.properties?.no_merges?.type).toBe('boolean')
      expect(tool?.inputSchema.required).not.toContain('no_merges')
    })
  })

  describe('Basic Shortlog Output', () => {
    it('should summarize commits by author from HEAD', async () => {
      const result = await invokeTool('git_shortlog', {})

      expect(result.isError).toBe(false)
      expect(result.content[0].type).toBe('text')
      const text = result.content[0].text || ''
      // Should show authors with their commits
      expect(text).toContain('Alice Author')
      expect(text).toContain('Bob Builder')
      expect(text).toContain('Carol Coder')
    })

    it('should group commits under author names', async () => {
      const result = await invokeTool('git_shortlog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show commit messages grouped under authors
      expect(text).toContain('Initial commit')
      expect(text).toContain('Add feature X')
    })

    it('should show all commit subjects for each author', async () => {
      const result = await invokeTool('git_shortlog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Alice has 3 commits
      expect(text).toContain('Initial commit')
      expect(text).toContain('Fix bug in feature X')
      expect(text).toContain('Add tests for feature X')
    })

    it('should default to HEAD when no revision specified', async () => {
      const result = await invokeTool('git_shortlog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include commits reachable from HEAD
      expect(text).toBeDefined()
      expect(text.length).toBeGreaterThan(0)
    })
  })

  describe('Revision Range Filtering', () => {
    it('should accept revision_range parameter', async () => {
      const result = await invokeTool('git_shortlog', {
        revision_range: 'HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('Alice Author')
    })

    it('should filter by specific commit range', async () => {
      const result = await invokeTool('git_shortlog', {
        revision_range: `${testCommitSha1}..${testCommitSha3}`,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include commits 2 and 3 only
      expect(text).toContain('Bob Builder') // commit 2
      expect(text).toContain('Alice Author') // commit 3
      // Should not include initial commit
      expect(text).not.toContain('Initial commit')
    })

    it('should support branch names as revision range', async () => {
      const result = await invokeTool('git_shortlog', {
        revision_range: 'feature',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // feature branch is at commit 3
      expect(text).toBeDefined()
    })

    it('should support tag names as revision range', async () => {
      const result = await invokeTool('git_shortlog', {
        revision_range: 'v1.0.0..v2.0.0',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should support HEAD~n notation', async () => {
      const result = await invokeTool('git_shortlog', {
        revision_range: 'HEAD~3..HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })
  })

  describe('Date Filtering', () => {
    it('should filter commits by since date', async () => {
      const result = await invokeTool('git_shortlog', {
        since: '2023-01-03',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include commits from Jan 3 onwards
      expect(text).toContain('Fix bug in feature X') // Jan 3
      expect(text).toContain('Update documentation') // Jan 4
      expect(text).toContain('Add tests for feature X') // Jan 5
      // Should not include earlier commits
      expect(text).not.toContain('Initial commit') // Jan 1
      expect(text).not.toContain('Add feature X') // Jan 2
    })

    it('should filter commits by until date', async () => {
      const result = await invokeTool('git_shortlog', {
        until: '2023-01-03',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include commits up to Jan 3
      expect(text).toContain('Initial commit') // Jan 1
      expect(text).toContain('Add feature X') // Jan 2
      expect(text).toContain('Fix bug in feature X') // Jan 3
      // Should not include later commits
      expect(text).not.toContain('Update documentation') // Jan 4
    })

    it('should combine since and until dates', async () => {
      const result = await invokeTool('git_shortlog', {
        since: '2023-01-02',
        until: '2023-01-04',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include commits in date range
      expect(text).toContain('Add feature X') // Jan 2
      expect(text).toContain('Fix bug in feature X') // Jan 3
      expect(text).toContain('Update documentation') // Jan 4
      // Should not include commits outside range
      expect(text).not.toContain('Initial commit') // Jan 1
      expect(text).not.toContain('Add tests for feature X') // Jan 5
    })

    it('should support ISO 8601 date format', async () => {
      const result = await invokeTool('git_shortlog', {
        since: '2023-01-03T00:00:00Z',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should support relative date format', async () => {
      const result = await invokeTool('git_shortlog', {
        since: '1 week ago',
      })

      expect(result.isError).toBe(false)
      // Should not error on relative dates
    })
  })

  describe('Numbered Option', () => {
    it('should show commit counts when numbered is true', async () => {
      const result = await invokeTool('git_shortlog', {
        numbered: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show count numbers
      expect(text).toMatch(/\d+/)
      // Alice has 3 commits, should show "3" somewhere
      expect(text).toMatch(/3\s+Alice Author|Alice Author.*3/)
    })

    it('should sort by commit count when numbered is true', async () => {
      const result = await invokeTool('git_shortlog', {
        numbered: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Authors should be sorted by commit count (descending)
      // Alice has 3, Bob has 2, Carol has 1
      const lines = text.split('\n')
      const authorLines = lines.filter(
        (l) => l.includes('Alice') || l.includes('Bob') || l.includes('Carol')
      )
      // Alice should appear before others
      const aliceIndex = text.indexOf('Alice Author')
      const bobIndex = text.indexOf('Bob Builder')
      const carolIndex = text.indexOf('Carol Coder')
      expect(aliceIndex).toBeLessThan(bobIndex)
      expect(bobIndex).toBeLessThan(carolIndex)
    })

    it('should sort alphabetically when numbered is false', async () => {
      const result = await invokeTool('git_shortlog', {
        numbered: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Authors should be sorted alphabetically
      const aliceIndex = text.indexOf('Alice Author')
      const bobIndex = text.indexOf('Bob Builder')
      const carolIndex = text.indexOf('Carol Coder')
      expect(aliceIndex).toBeLessThan(bobIndex)
      expect(bobIndex).toBeLessThan(carolIndex)
    })
  })

  describe('Summary Option', () => {
    it('should show only counts when summary is true', async () => {
      const result = await invokeTool('git_shortlog', {
        summary: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show author names with counts
      expect(text).toContain('Alice Author')
      expect(text).toMatch(/\d+/)
      // Should NOT show individual commit messages
      expect(text).not.toContain('Initial commit')
      expect(text).not.toContain('Add feature X')
    })

    it('should show commits list when summary is false', async () => {
      const result = await invokeTool('git_shortlog', {
        summary: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show individual commit messages
      expect(text).toContain('Initial commit')
      expect(text).toContain('Add feature X')
    })

    it('should combine summary and numbered options', async () => {
      const result = await invokeTool('git_shortlog', {
        summary: true,
        numbered: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show counts and sort by count
      expect(text).toMatch(/\d+/)
      // Alice (3 commits) should appear first
      const aliceIndex = text.indexOf('Alice')
      const bobIndex = text.indexOf('Bob')
      expect(aliceIndex).toBeLessThan(bobIndex)
    })
  })

  describe('Email Option', () => {
    it('should show email addresses when email is true', async () => {
      const result = await invokeTool('git_shortlog', {
        email: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show email addresses
      expect(text).toContain('alice@example.com')
      expect(text).toContain('bob@example.com')
      expect(text).toContain('carol@example.com')
    })

    it('should hide email addresses when email is false', async () => {
      const result = await invokeTool('git_shortlog', {
        email: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should NOT show email addresses
      expect(text).not.toContain('alice@example.com')
      expect(text).not.toContain('bob@example.com')
      // Should still show author names
      expect(text).toContain('Alice Author')
      expect(text).toContain('Bob Builder')
    })

    it('should format email in angle brackets when shown', async () => {
      const result = await invokeTool('git_shortlog', {
        email: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Email should be in <email> format
      expect(text).toMatch(/<[^>]+@[^>]+>/)
    })
  })

  describe('No Merges Option', () => {
    it('should exclude merge commits when no_merges is true', async () => {
      const result = await invokeTool('git_shortlog', {
        no_merges: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should NOT include merge commit message
      expect(text).not.toContain('Merge branch')
      // Bob should only have 1 commit (Add feature X), not 2
    })

    it('should include merge commits when no_merges is false', async () => {
      const result = await invokeTool('git_shortlog', {
        no_merges: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include merge commit
      expect(text).toContain('Merge branch')
    })

    it('should include merge commits by default', async () => {
      const result = await invokeTool('git_shortlog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Default should include merge commits
      expect(text).toContain('Merge branch')
    })

    it('should correctly count commits with no_merges', async () => {
      const result = await invokeTool('git_shortlog', {
        summary: true,
        numbered: true,
        no_merges: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Bob should have 1 commit (not 2) when excluding merges
      // The line for Bob should show "1" not "2"
      const bobLine = text.split('\n').find((l) => l.includes('Bob'))
      expect(bobLine).toBeDefined()
      expect(bobLine).toMatch(/^\s*1\s+Bob|Bob.*\s1$/)
    })
  })

  describe('Combined Options', () => {
    it('should combine all options correctly', async () => {
      const result = await invokeTool('git_shortlog', {
        revision_range: 'HEAD',
        since: '2023-01-01',
        until: '2023-01-06',
        numbered: true,
        summary: true,
        email: true,
        no_merges: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should be summary (no commit messages)
      expect(text).not.toContain('Initial commit')
      // Should have emails
      expect(text).toMatch(/@example\.com/)
      // Should be numbered/sorted
      expect(text).toMatch(/\d+/)
    })

    it('should combine date range with no_merges', async () => {
      const result = await invokeTool('git_shortlog', {
        since: '2023-01-05',
        no_merges: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should only include non-merge commits from Jan 5+
      expect(text).toContain('Add tests for feature X')
      expect(text).not.toContain('Merge branch')
    })

    it('should combine revision range with summary', async () => {
      const result = await invokeTool('git_shortlog', {
        revision_range: `${testCommitSha1}..${testCommitSha4}`,
        summary: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show summary counts only
      expect(text).toMatch(/\d+/)
      expect(text).not.toContain('Add feature X')
    })
  })

  describe('Output Formatting', () => {
    it('should format output like git shortlog', async () => {
      const result = await invokeTool('git_shortlog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should have author name followed by commit count
      // Format: "Author Name (count):" or similar
      expect(text).toMatch(/Alice Author/i)
    })

    it('should indent commit messages under author', async () => {
      const result = await invokeTool('git_shortlog', {
        summary: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Commit messages should be indented
      expect(text).toMatch(/^\s+Initial commit/m)
    })

    it('should show commit count in parentheses or before author', async () => {
      const result = await invokeTool('git_shortlog', {
        numbered: true,
        summary: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show counts in standard format
      // Either "  3  Alice Author" or "Alice Author (3)"
      expect(text).toMatch(/\d+\s+\w+|\w+.*\(\d+\)/)
    })

    it('should separate authors with blank line', async () => {
      const result = await invokeTool('git_shortlog', {
        summary: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Authors should be separated
      expect(text).toBeDefined()
    })

    it('should handle long author names gracefully', async () => {
      // Mock a commit with long author name
      mockContext.objectStore.getCommit = async (sha: string) => {
        if (sha === testCommitSha1) {
          return {
            ...mockCommit1,
            author: {
              ...mockCommit1.author,
              name: 'A Very Long Author Name That Goes On And On',
            },
          }
        }
        if (sha === testCommitSha2) return mockCommit2
        if (sha === testCommitSha3) return mockCommit3
        if (sha === testCommitSha4) return mockCommit4
        if (sha === testCommitSha5) return mockCommit5
        if (sha === testCommitSha6) return mockCommit6
        return null
      }

      const result = await invokeTool('git_shortlog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('A Very Long Author Name')
    })
  })

  describe('Error Handling', () => {
    it('should return error for invalid revision range', async () => {
      const result = await invokeTool('git_shortlog', {
        revision_range: 'nonexistent-branch',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should return error for invalid date format in since', async () => {
      const result = await invokeTool('git_shortlog', {
        since: 'not-a-valid-date',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|date|format/i)
    })

    it('should return error for invalid date format in until', async () => {
      const result = await invokeTool('git_shortlog', {
        until: 'invalid-date-format',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|date|format/i)
    })

    it('should return error when repository context not set', async () => {
      setRepositoryContext(null)

      const result = await invokeTool('git_shortlog', {})

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/repository context|not available/i)

      // Restore context for other tests
      setRepositoryContext(mockContext)
    })

    it('should reject shell injection in revision_range', async () => {
      const result = await invokeTool('git_shortlog', {
        revision_range: 'HEAD; rm -rf /',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should handle empty repository gracefully', async () => {
      mockContext.refStore.getHead = async () => null
      mockContext.refStore.getSymbolicRef = async () => null

      const result = await invokeTool('git_shortlog', {})

      // Should either return empty result or appropriate message
      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Empty or no commits message
      expect(text.trim().length).toBeGreaterThanOrEqual(0)
    })
  })

  describe('Edge Cases', () => {
    it('should handle single commit repository', async () => {
      mockContext.refStore.getHead = async () => testCommitSha1

      const result = await invokeTool('git_shortlog', {
        revision_range: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('Alice Author')
      expect(text).toContain('Initial commit')
    })

    it('should handle author with special characters in name', async () => {
      mockContext.objectStore.getCommit = async (sha: string) => {
        if (sha === testCommitSha1) {
          return {
            ...mockCommit1,
            author: {
              ...mockCommit1.author,
              name: "O'Connor, José",
            },
          }
        }
        return null
      }

      const result = await invokeTool('git_shortlog', {
        revision_range: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain("O'Connor")
    })

    it('should handle commits with empty message', async () => {
      mockContext.objectStore.getCommit = async (sha: string) => {
        if (sha === testCommitSha1) {
          return {
            ...mockCommit1,
            message: '',
          }
        }
        return null
      }

      const result = await invokeTool('git_shortlog', {
        revision_range: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      // Should handle gracefully
    })

    it('should handle commits with multiline messages', async () => {
      mockContext.objectStore.getCommit = async (sha: string) => {
        if (sha === testCommitSha1) {
          return {
            ...mockCommit1,
            message: 'Subject line\n\nBody paragraph 1\n\nBody paragraph 2',
          }
        }
        return null
      }

      const result = await invokeTool('git_shortlog', {
        revision_range: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should only show subject line
      expect(text).toContain('Subject line')
      expect(text).not.toContain('Body paragraph')
    })

    it('should handle author with email only (no name)', async () => {
      mockContext.objectStore.getCommit = async (sha: string) => {
        if (sha === testCommitSha1) {
          return {
            ...mockCommit1,
            author: {
              ...mockCommit1.author,
              name: '',
              email: 'anonymous@example.com',
            },
          }
        }
        return null
      }

      const result = await invokeTool('git_shortlog', {
        revision_range: testCommitSha1,
        email: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('anonymous@example.com')
    })

    it('should handle same author with different emails', async () => {
      // Bob has same name but different email in two commits
      mockContext.objectStore.getCommit = async (sha: string) => {
        if (sha === testCommitSha1) return mockCommit1
        if (sha === testCommitSha2) {
          return {
            ...mockCommit2,
            author: {
              ...mockCommit2.author,
              email: 'bob.work@company.com',
            },
          }
        }
        if (sha === testCommitSha3) {
          return {
            ...mockCommit3,
            author: {
              name: 'Bob Builder',
              email: 'bob.personal@gmail.com',
              timestamp: mockCommit3.author.timestamp,
              timezone: mockCommit3.author.timezone,
            },
          }
        }
        if (sha === testCommitSha4) return mockCommit4
        if (sha === testCommitSha5) return mockCommit5
        if (sha === testCommitSha6) return mockCommit6
        return null
      }

      const result = await invokeTool('git_shortlog', {
        email: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Could group by name only or by name+email
      // Both interpretations are valid
      expect(text).toContain('Bob Builder')
    })

    it('should handle abbreviated SHA in revision range', async () => {
      const shortSha = testCommitSha3.substring(0, 7)
      const result = await invokeTool('git_shortlog', {
        revision_range: shortSha,
      })

      // Should resolve short SHA
      expect(result).toBeDefined()
    })

    it('should handle range with no commits', async () => {
      const result = await invokeTool('git_shortlog', {
        revision_range: `${testCommitSha4}..${testCommitSha1}`,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Empty range should produce empty or minimal output
      expect(text.trim()).toBe('')
    })

    it('should handle very long commit messages', async () => {
      const longMessage = 'A'.repeat(1000)
      mockContext.objectStore.getCommit = async (sha: string) => {
        if (sha === testCommitSha1) {
          return {
            ...mockCommit1,
            message: longMessage,
          }
        }
        return null
      }

      const result = await invokeTool('git_shortlog', {
        revision_range: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      // Should handle without error, may truncate
    })
  })

  describe('Performance', () => {
    it('should handle request efficiently', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_shortlog', {})

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      // Should complete within reasonable time
      expect(elapsed).toBeLessThan(5000)
    })

    it('should handle large number of commits', async () => {
      // Mock many commits
      const manyCommits: Record<string, CommitObject> = {}
      const authorNames = ['Alice', 'Bob', 'Carol', 'Dave', 'Eve']
      let parentSha = ''

      for (let i = 0; i < 100; i++) {
        const sha = `sha${i.toString().padStart(36, '0')}`
        const authorIndex = i % authorNames.length
        manyCommits[sha] = {
          type: 'commit',
          data: new Uint8Array(),
          tree: testTreeSha,
          parents: parentSha ? [parentSha] : [],
          author: {
            name: `${authorNames[authorIndex]} Author`,
            email: `${authorNames[authorIndex].toLowerCase()}@example.com`,
            timestamp: 1672531200 + i * 86400,
            timezone: '+0000',
          },
          committer: {
            name: `${authorNames[authorIndex]} Author`,
            email: `${authorNames[authorIndex].toLowerCase()}@example.com`,
            timestamp: 1672531200 + i * 86400,
            timezone: '+0000',
          },
          message: `Commit ${i}: Some work`,
        }
        parentSha = sha
      }

      const latestSha = `sha${(99).toString().padStart(36, '0')}`
      mockContext.objectStore.getCommit = async (sha: string) => manyCommits[sha] || null
      mockContext.refStore.getHead = async () => latestSha

      const startTime = Date.now()
      const result = await invokeTool('git_shortlog', {
        revision_range: latestSha,
      })
      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      // Should complete within reasonable time even with many commits
      expect(elapsed).toBeLessThan(10000)
    })
  })
})
