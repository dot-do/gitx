import { describe, it, expect, beforeEach } from 'vitest'
import {
  GITLINK_MODE,
  GITMODULES_PATH,
  parseGitmodules,
  serializeGitmodules,
  isGitlink,
  createGitlinkEntry,
  getSubmodules,
  getSubmodule,
  parseGitmodulesBlob,
  createGitmodulesBlob,
  addSubmoduleConfig,
  removeSubmoduleConfig,
  updateSubmoduleConfig,
  isValidSubmodulePath,
  isValidSubmoduleUrl,
  SubmoduleConfig,
} from '../../src/ops/submodule'
import type { TreeEntry, ObjectType } from '../../src/types/objects'
import type { ObjectStore } from '../../src/types/storage'

// ============================================================================
// Test Helpers
// ============================================================================

const encoder = new TextEncoder()

const sampleCommitSha = 'a'.repeat(40)
const sampleTreeSha = 'b'.repeat(40)
const sampleBlobSha = 'c'.repeat(40)
const sampleSubmoduleSha = 'd'.repeat(40)

/**
 * Create a mock object store for testing
 */
function createMockStore(
  objects: Map<string, { type: ObjectType; data: Uint8Array }> = new Map(),
  trees: Map<string, { entries: TreeEntry[] }> = new Map()
): ObjectStore {
  const storedObjects = new Map(objects)
  const storedTrees = new Map(trees)
  const refs = new Map<string, string>()
  let nextSha = 1

  return {
    async getObject(sha: string) {
      return storedObjects.get(sha) ?? null
    },
    async storeObject(type: ObjectType, data: Uint8Array) {
      const sha = `mock${String(nextSha++).padStart(36, '0')}`
      storedObjects.set(sha, { type, data })
      return sha
    },
    async hasObject(sha: string) {
      return storedObjects.has(sha)
    },
    async getRef(refName: string) {
      return refs.get(refName) ?? null
    },
    async setRef(refName: string, sha: string) {
      refs.set(refName, sha)
    },
    async deleteRef(refName: string) {
      return refs.delete(refName)
    },
    async listRefs(prefix: string) {
      const result: Array<{ name: string; sha: string }> = []
      for (const [name, sha] of refs) {
        if (name.startsWith(prefix)) {
          result.push({ name, sha })
        }
      }
      return result
    },
    async getTree(sha: string) {
      const tree = storedTrees.get(sha)
      if (tree) {
        return {
          type: 'tree' as const,
          data: new Uint8Array(),
          entries: tree.entries,
        }
      }
      return null
    },
    async getBlob(sha: string) {
      const obj = storedObjects.get(sha)
      if (obj && obj.type === 'blob') {
        return obj.data
      }
      return null
    },
    async exists(sha: string) {
      return storedObjects.has(sha) || storedTrees.has(sha)
    },
  }
}

// ============================================================================
// Constants Tests
// ============================================================================

describe('Constants', () => {
  it('should have correct GITLINK_MODE', () => {
    expect(GITLINK_MODE).toBe('160000')
  })

  it('should have correct GITMODULES_PATH', () => {
    expect(GITMODULES_PATH).toBe('.gitmodules')
  })
})

// ============================================================================
// parseGitmodules Tests
// ============================================================================

describe('parseGitmodules', () => {
  describe('Basic parsing', () => {
    it('should parse a single submodule', () => {
      const content = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git`

      const modules = parseGitmodules(content)

      expect(modules).toHaveLength(1)
      expect(modules[0]).toEqual({
        name: 'lib',
        path: 'lib',
        url: 'https://github.com/user/lib.git',
      })
    })

    it('should parse multiple submodules', () => {
      const content = `[submodule "lib1"]
\tpath = lib1
\turl = https://github.com/user/lib1.git

[submodule "lib2"]
\tpath = lib2
\turl = https://github.com/user/lib2.git`

      const modules = parseGitmodules(content)

      expect(modules).toHaveLength(2)
      expect(modules[0]?.path).toBe('lib1')
      expect(modules[1]?.path).toBe('lib2')
    })

    it('should parse submodule with branch', () => {
      const content = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git
\tbranch = main`

      const modules = parseGitmodules(content)

      expect(modules[0]?.branch).toBe('main')
    })

    it('should parse nested path submodule', () => {
      const content = `[submodule "vendor/external/lib"]
\tpath = vendor/external/lib
\turl = https://github.com/user/lib.git`

      const modules = parseGitmodules(content)

      expect(modules[0]?.path).toBe('vendor/external/lib')
      expect(modules[0]?.name).toBe('vendor/external/lib')
    })
  })

  describe('Optional fields', () => {
    it('should parse shallow option', () => {
      const content = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git
\tshallow = true`

      const modules = parseGitmodules(content)

      expect(modules[0]?.shallow).toBe(true)
    })

    it('should parse update option', () => {
      const content = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git
\tupdate = rebase`

      const modules = parseGitmodules(content)

      expect(modules[0]?.update).toBe('rebase')
    })

    it('should parse ignore option', () => {
      const content = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git
\tignore = dirty`

      const modules = parseGitmodules(content)

      expect(modules[0]?.ignore).toBe('dirty')
    })

    it('should parse fetchRecurseSubmodules option', () => {
      const content = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git
\tfetchRecurseSubmodules = true`

      const modules = parseGitmodules(content)

      expect(modules[0]?.fetchRecurseSubmodules).toBe(true)
    })
  })

  describe('Format variations', () => {
    it('should parse without tabs (spaces only)', () => {
      const content = `[submodule "lib"]
    path = lib
    url = https://github.com/user/lib.git`

      const modules = parseGitmodules(content)

      expect(modules).toHaveLength(1)
      expect(modules[0]?.path).toBe('lib')
    })

    it('should parse key=value without spaces', () => {
      const content = `[submodule "lib"]
path=lib
url=https://github.com/user/lib.git`

      const modules = parseGitmodules(content)

      expect(modules).toHaveLength(1)
      expect(modules[0]?.path).toBe('lib')
      expect(modules[0]?.url).toBe('https://github.com/user/lib.git')
    })

    it('should skip comments', () => {
      const content = `# This is a comment
[submodule "lib"]
\t; Another comment
\tpath = lib
\turl = https://github.com/user/lib.git`

      const modules = parseGitmodules(content)

      expect(modules).toHaveLength(1)
    })

    it('should skip empty lines', () => {
      const content = `

[submodule "lib"]

\tpath = lib

\turl = https://github.com/user/lib.git

`

      const modules = parseGitmodules(content)

      expect(modules).toHaveLength(1)
    })

    it('should handle empty content', () => {
      const modules = parseGitmodules('')

      expect(modules).toHaveLength(0)
    })
  })

  describe('Edge cases', () => {
    it('should skip non-submodule sections', () => {
      const content = `[core]
\trepositoryformatversion = 0

[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git

[remote "origin"]
\turl = https://github.com/user/repo.git`

      const modules = parseGitmodules(content)

      expect(modules).toHaveLength(1)
      expect(modules[0]?.name).toBe('lib')
    })

    it('should handle submodule name with spaces in quotes', () => {
      const content = `[submodule "my library"]
\tpath = my-library
\turl = https://github.com/user/lib.git`

      const modules = parseGitmodules(content)

      expect(modules[0]?.name).toBe('my library')
      expect(modules[0]?.path).toBe('my-library')
    })

    it('should skip incomplete submodules (missing path)', () => {
      const content = `[submodule "lib"]
\turl = https://github.com/user/lib.git`

      const modules = parseGitmodules(content)

      expect(modules).toHaveLength(0)
    })

    it('should skip incomplete submodules (missing url)', () => {
      const content = `[submodule "lib"]
\tpath = lib`

      const modules = parseGitmodules(content)

      expect(modules).toHaveLength(0)
    })
  })
})

// ============================================================================
// serializeGitmodules Tests
// ============================================================================

describe('serializeGitmodules', () => {
  it('should serialize a single submodule', () => {
    const modules: SubmoduleConfig[] = [{
      name: 'lib',
      path: 'lib',
      url: 'https://github.com/user/lib.git',
    }]

    const content = serializeGitmodules(modules)

    expect(content).toContain('[submodule "lib"]')
    expect(content).toContain('\tpath = lib')
    expect(content).toContain('\turl = https://github.com/user/lib.git')
  })

  it('should serialize multiple submodules', () => {
    const modules: SubmoduleConfig[] = [
      { name: 'lib1', path: 'lib1', url: 'https://github.com/user/lib1.git' },
      { name: 'lib2', path: 'lib2', url: 'https://github.com/user/lib2.git' },
    ]

    const content = serializeGitmodules(modules)

    expect(content).toContain('[submodule "lib1"]')
    expect(content).toContain('[submodule "lib2"]')
  })

  it('should serialize with branch', () => {
    const modules: SubmoduleConfig[] = [{
      name: 'lib',
      path: 'lib',
      url: 'https://github.com/user/lib.git',
      branch: 'main',
    }]

    const content = serializeGitmodules(modules)

    expect(content).toContain('\tbranch = main')
  })

  it('should serialize all optional fields', () => {
    const modules: SubmoduleConfig[] = [{
      name: 'lib',
      path: 'lib',
      url: 'https://github.com/user/lib.git',
      branch: 'main',
      shallow: true,
      update: 'rebase',
      ignore: 'dirty',
      fetchRecurseSubmodules: true,
    }]

    const content = serializeGitmodules(modules)

    expect(content).toContain('\tbranch = main')
    expect(content).toContain('\tshallow = true')
    expect(content).toContain('\tupdate = rebase')
    expect(content).toContain('\tignore = dirty')
    expect(content).toContain('\tfetchRecurseSubmodules = true')
  })

  it('should serialize empty array', () => {
    const content = serializeGitmodules([])

    expect(content).toBe('')
  })

  it('should roundtrip parse and serialize', () => {
    const original: SubmoduleConfig[] = [
      {
        name: 'lib1',
        path: 'lib1',
        url: 'https://github.com/user/lib1.git',
        branch: 'main',
      },
      {
        name: 'lib2',
        path: 'vendor/lib2',
        url: 'git@github.com:user/lib2.git',
      },
    ]

    const serialized = serializeGitmodules(original)
    const parsed = parseGitmodules(serialized)

    expect(parsed).toHaveLength(2)
    expect(parsed[0]).toEqual(original[0])
    expect(parsed[1]).toEqual(original[1])
  })
})

// ============================================================================
// isGitlink Tests
// ============================================================================

describe('isGitlink', () => {
  it('should return true for gitlink entry', () => {
    const entry: TreeEntry = {
      mode: '160000',
      name: 'submodule',
      sha: sampleSubmoduleSha,
    }

    expect(isGitlink(entry)).toBe(true)
  })

  it('should return false for regular file', () => {
    const entry: TreeEntry = {
      mode: '100644',
      name: 'file.txt',
      sha: sampleBlobSha,
    }

    expect(isGitlink(entry)).toBe(false)
  })

  it('should return false for executable file', () => {
    const entry: TreeEntry = {
      mode: '100755',
      name: 'script.sh',
      sha: sampleBlobSha,
    }

    expect(isGitlink(entry)).toBe(false)
  })

  it('should return false for directory', () => {
    const entry: TreeEntry = {
      mode: '040000',
      name: 'src',
      sha: sampleTreeSha,
    }

    expect(isGitlink(entry)).toBe(false)
  })

  it('should return false for symlink', () => {
    const entry: TreeEntry = {
      mode: '120000',
      name: 'link',
      sha: sampleBlobSha,
    }

    expect(isGitlink(entry)).toBe(false)
  })
})

// ============================================================================
// createGitlinkEntry Tests
// ============================================================================

describe('createGitlinkEntry', () => {
  it('should create gitlink entry with valid SHA', () => {
    const entry = createGitlinkEntry('submodule', sampleSubmoduleSha)

    expect(entry.mode).toBe('160000')
    expect(entry.name).toBe('submodule')
    expect(entry.sha).toBe(sampleSubmoduleSha)
  })

  it('should normalize SHA to lowercase', () => {
    const upperSha = 'ABCDEF1234567890ABCDEF1234567890ABCDEF12'
    const entry = createGitlinkEntry('submodule', upperSha)

    expect(entry.sha).toBe(upperSha.toLowerCase())
  })

  it('should throw for invalid SHA format', () => {
    expect(() => createGitlinkEntry('sub', 'invalid')).toThrow('Invalid commit SHA')
  })

  it('should throw for SHA with wrong length', () => {
    expect(() => createGitlinkEntry('sub', 'abc123')).toThrow('Invalid commit SHA')
  })
})

// ============================================================================
// getSubmodules Tests
// ============================================================================

describe('getSubmodules', () => {
  it('should return empty array when no .gitmodules exists', async () => {
    const commitData = encoder.encode(`tree ${sampleTreeSha}\nauthor Test <test@example.com> 1234567890 +0000\ncommitter Test <test@example.com> 1234567890 +0000\n\ncommit message`)

    const store = createMockStore(
      new Map([
        [sampleCommitSha, { type: 'commit', data: commitData }],
      ]),
      new Map([
        [sampleTreeSha, { entries: [] }],
      ])
    )

    await store.setRef('HEAD', sampleCommitSha)

    const submodules = await getSubmodules('HEAD', store)

    expect(submodules).toHaveLength(0)
  })

  it('should return submodules with their commit SHAs', async () => {
    const gitmodulesContent = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git`

    const gitmodulesSha = 'e'.repeat(40)

    const commitData = encoder.encode(`tree ${sampleTreeSha}\nauthor Test <test@example.com> 1234567890 +0000\ncommitter Test <test@example.com> 1234567890 +0000\n\ncommit message`)

    const store = createMockStore(
      new Map([
        [sampleCommitSha, { type: 'commit', data: commitData }],
        [gitmodulesSha, { type: 'blob', data: encoder.encode(gitmodulesContent) }],
      ]),
      new Map([
        [sampleTreeSha, {
          entries: [
            { mode: '100644', name: '.gitmodules', sha: gitmodulesSha },
            { mode: '160000', name: 'lib', sha: sampleSubmoduleSha },
          ],
        }],
      ])
    )

    await store.setRef('HEAD', sampleCommitSha)

    const submodules = await getSubmodules('HEAD', store)

    expect(submodules).toHaveLength(1)
    expect(submodules[0]?.config.path).toBe('lib')
    expect(submodules[0]?.config.url).toBe('https://github.com/user/lib.git')
    expect(submodules[0]?.commitSha).toBe(sampleSubmoduleSha)
  })

  it('should resolve branch ref', async () => {
    const commitData = encoder.encode(`tree ${sampleTreeSha}\nauthor Test <test@example.com> 1234567890 +0000\ncommitter Test <test@example.com> 1234567890 +0000\n\ncommit message`)

    const store = createMockStore(
      new Map([
        [sampleCommitSha, { type: 'commit', data: commitData }],
      ]),
      new Map([
        [sampleTreeSha, { entries: [] }],
      ])
    )

    await store.setRef('refs/heads/main', sampleCommitSha)

    const submodules = await getSubmodules('main', store)

    expect(submodules).toHaveLength(0)
  })

  it('should throw for invalid ref', async () => {
    const store = createMockStore()

    await expect(getSubmodules('nonexistent', store)).rejects.toThrow('Could not resolve ref')
  })

  it('should throw for non-commit object', async () => {
    const store = createMockStore(
      new Map([
        [sampleBlobSha, { type: 'blob', data: encoder.encode('content') }],
      ])
    )

    await expect(getSubmodules(sampleBlobSha, store)).rejects.toThrow('Not a commit')
  })
})

// ============================================================================
// getSubmodule Tests
// ============================================================================

describe('getSubmodule', () => {
  it('should return null for non-existent submodule', async () => {
    const commitData = encoder.encode(`tree ${sampleTreeSha}\nauthor Test <test@example.com> 1234567890 +0000\ncommitter Test <test@example.com> 1234567890 +0000\n\ncommit message`)

    const store = createMockStore(
      new Map([
        [sampleCommitSha, { type: 'commit', data: commitData }],
      ]),
      new Map([
        [sampleTreeSha, { entries: [] }],
      ])
    )

    await store.setRef('HEAD', sampleCommitSha)

    const submodule = await getSubmodule('lib', 'HEAD', store)

    expect(submodule).toBeNull()
  })

  it('should return specific submodule by path', async () => {
    const gitmodulesContent = `[submodule "lib1"]
\tpath = lib1
\turl = https://github.com/user/lib1.git

[submodule "lib2"]
\tpath = lib2
\turl = https://github.com/user/lib2.git`

    const gitmodulesSha = 'e'.repeat(40)
    const lib2Sha = 'f'.repeat(40)

    const commitData = encoder.encode(`tree ${sampleTreeSha}\nauthor Test <test@example.com> 1234567890 +0000\ncommitter Test <test@example.com> 1234567890 +0000\n\ncommit message`)

    const store = createMockStore(
      new Map([
        [sampleCommitSha, { type: 'commit', data: commitData }],
        [gitmodulesSha, { type: 'blob', data: encoder.encode(gitmodulesContent) }],
      ]),
      new Map([
        [sampleTreeSha, {
          entries: [
            { mode: '100644', name: '.gitmodules', sha: gitmodulesSha },
            { mode: '160000', name: 'lib1', sha: sampleSubmoduleSha },
            { mode: '160000', name: 'lib2', sha: lib2Sha },
          ],
        }],
      ])
    )

    await store.setRef('HEAD', sampleCommitSha)

    const submodule = await getSubmodule('lib2', 'HEAD', store)

    expect(submodule).not.toBeNull()
    expect(submodule?.config.path).toBe('lib2')
    expect(submodule?.commitSha).toBe(lib2Sha)
  })
})

// ============================================================================
// parseGitmodulesBlob / createGitmodulesBlob Tests
// ============================================================================

describe('parseGitmodulesBlob', () => {
  it('should parse blob content', () => {
    const content = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git`

    const blob = encoder.encode(content)
    const modules = parseGitmodulesBlob(blob)

    expect(modules).toHaveLength(1)
    expect(modules[0]?.path).toBe('lib')
  })
})

describe('createGitmodulesBlob', () => {
  it('should create blob content', () => {
    const modules: SubmoduleConfig[] = [{
      name: 'lib',
      path: 'lib',
      url: 'https://github.com/user/lib.git',
    }]

    const blob = createGitmodulesBlob(modules)
    const content = new TextDecoder().decode(blob)

    expect(content).toContain('[submodule "lib"]')
    expect(content).toContain('path = lib')
  })

  it('should roundtrip with parseGitmodulesBlob', () => {
    const original: SubmoduleConfig[] = [{
      name: 'lib',
      path: 'lib',
      url: 'https://github.com/user/lib.git',
      branch: 'main',
    }]

    const blob = createGitmodulesBlob(original)
    const parsed = parseGitmodulesBlob(blob)

    expect(parsed).toEqual(original)
  })
})

// ============================================================================
// addSubmoduleConfig Tests
// ============================================================================

describe('addSubmoduleConfig', () => {
  it('should add submodule to empty content', () => {
    const config: SubmoduleConfig = {
      name: 'lib',
      path: 'lib',
      url: 'https://github.com/user/lib.git',
    }

    const result = addSubmoduleConfig('', config)
    const parsed = parseGitmodules(result)

    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toEqual(config)
  })

  it('should add submodule to existing content', () => {
    const existing = `[submodule "lib1"]
\tpath = lib1
\turl = https://github.com/user/lib1.git`

    const config: SubmoduleConfig = {
      name: 'lib2',
      path: 'lib2',
      url: 'https://github.com/user/lib2.git',
    }

    const result = addSubmoduleConfig(existing, config)
    const parsed = parseGitmodules(result)

    expect(parsed).toHaveLength(2)
    expect(parsed[1]).toEqual(config)
  })

  it('should throw if path already exists', () => {
    const existing = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git`

    const config: SubmoduleConfig = {
      name: 'lib-new',
      path: 'lib',
      url: 'https://github.com/other/lib.git',
    }

    expect(() => addSubmoduleConfig(existing, config)).toThrow("already exists")
  })

  it('should throw if name already exists', () => {
    const existing = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git`

    const config: SubmoduleConfig = {
      name: 'lib',
      path: 'lib-new',
      url: 'https://github.com/other/lib.git',
    }

    expect(() => addSubmoduleConfig(existing, config)).toThrow("already exists")
  })
})

// ============================================================================
// removeSubmoduleConfig Tests
// ============================================================================

describe('removeSubmoduleConfig', () => {
  it('should remove submodule by path', () => {
    const existing = `[submodule "lib1"]
\tpath = lib1
\turl = https://github.com/user/lib1.git

[submodule "lib2"]
\tpath = lib2
\turl = https://github.com/user/lib2.git`

    const result = removeSubmoduleConfig(existing, 'lib1')
    const parsed = parseGitmodules(result)

    expect(parsed).toHaveLength(1)
    expect(parsed[0]?.path).toBe('lib2')
  })

  it('should throw if path not found', () => {
    const existing = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git`

    expect(() => removeSubmoduleConfig(existing, 'nonexistent')).toThrow("not found")
  })

  it('should handle removing last submodule', () => {
    const existing = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git`

    const result = removeSubmoduleConfig(existing, 'lib')
    const parsed = parseGitmodules(result)

    expect(parsed).toHaveLength(0)
  })
})

// ============================================================================
// updateSubmoduleConfig Tests
// ============================================================================

describe('updateSubmoduleConfig', () => {
  it('should update URL', () => {
    const existing = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git`

    const result = updateSubmoduleConfig(existing, 'lib', {
      url: 'https://github.com/other/lib.git',
    })
    const parsed = parseGitmodules(result)

    expect(parsed[0]?.url).toBe('https://github.com/other/lib.git')
  })

  it('should update branch', () => {
    const existing = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git`

    const result = updateSubmoduleConfig(existing, 'lib', {
      branch: 'develop',
    })
    const parsed = parseGitmodules(result)

    expect(parsed[0]?.branch).toBe('develop')
  })

  it('should update multiple fields', () => {
    const existing = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git`

    const result = updateSubmoduleConfig(existing, 'lib', {
      url: 'https://github.com/other/lib.git',
      branch: 'main',
      shallow: true,
    })
    const parsed = parseGitmodules(result)

    expect(parsed[0]?.url).toBe('https://github.com/other/lib.git')
    expect(parsed[0]?.branch).toBe('main')
    expect(parsed[0]?.shallow).toBe(true)
  })

  it('should throw if path not found', () => {
    const existing = `[submodule "lib"]
\tpath = lib
\turl = https://github.com/user/lib.git`

    expect(() => updateSubmoduleConfig(existing, 'nonexistent', { branch: 'main' })).toThrow("not found")
  })
})

// ============================================================================
// isValidSubmodulePath Tests
// ============================================================================

describe('isValidSubmodulePath', () => {
  it('should accept simple path', () => {
    expect(isValidSubmodulePath('lib')).toBe(true)
  })

  it('should accept nested path', () => {
    expect(isValidSubmodulePath('vendor/external/lib')).toBe(true)
  })

  it('should reject empty path', () => {
    expect(isValidSubmodulePath('')).toBe(false)
  })

  it('should reject leading slash', () => {
    expect(isValidSubmodulePath('/lib')).toBe(false)
  })

  it('should reject trailing slash', () => {
    expect(isValidSubmodulePath('lib/')).toBe(false)
  })

  it('should reject double slash', () => {
    expect(isValidSubmodulePath('vendor//lib')).toBe(false)
  })

  it('should reject . component', () => {
    expect(isValidSubmodulePath('vendor/./lib')).toBe(false)
  })

  it('should reject .. component', () => {
    expect(isValidSubmodulePath('vendor/../lib')).toBe(false)
  })

  it('should reject .git directory', () => {
    expect(isValidSubmodulePath('.git')).toBe(false)
    expect(isValidSubmodulePath('vendor/.git/lib')).toBe(false)
  })
})

// ============================================================================
// isValidSubmoduleUrl Tests
// ============================================================================

describe('isValidSubmoduleUrl', () => {
  it('should accept HTTPS URL', () => {
    expect(isValidSubmoduleUrl('https://github.com/user/repo.git')).toBe(true)
  })

  it('should accept HTTP URL', () => {
    expect(isValidSubmoduleUrl('http://github.com/user/repo.git')).toBe(true)
  })

  it('should accept SSH URL (git@host:path)', () => {
    expect(isValidSubmoduleUrl('git@github.com:user/repo.git')).toBe(true)
  })

  it('should accept SSH URL (ssh://)', () => {
    expect(isValidSubmoduleUrl('ssh://git@github.com/user/repo.git')).toBe(true)
  })

  it('should accept git protocol URL', () => {
    expect(isValidSubmoduleUrl('git://github.com/user/repo.git')).toBe(true)
  })

  it('should accept absolute file path', () => {
    expect(isValidSubmoduleUrl('/path/to/repo')).toBe(true)
  })

  it('should accept relative file path with ./', () => {
    expect(isValidSubmoduleUrl('./relative/path')).toBe(true)
  })

  it('should accept relative file path with ../', () => {
    expect(isValidSubmoduleUrl('../sibling/repo')).toBe(true)
  })

  it('should reject empty URL', () => {
    expect(isValidSubmoduleUrl('')).toBe(false)
  })

  it('should reject invalid URL', () => {
    expect(isValidSubmoduleUrl('not a url')).toBe(false)
  })
})
