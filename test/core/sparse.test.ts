import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  SparseManager,
  SparseError,
  SparseConfig,
  SparseStatus,
  SparseIndexEntry,
  enableSparseCheckout,
  disableSparseCheckout,
  setSparseCheckout,
  addSparsePatterns,
  listSparsePatterns,
  getSparseStatus,
  initSparseCheckout
} from '../../src/core/sparse'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary git repository for testing
 */
async function createTestRepo(): Promise<{ repoPath: string; gitDir: string; cleanup: () => Promise<void> }> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-sparse-test-'))
  const repoPath = tempDir
  const gitDir = path.join(repoPath, '.git')

  // Create .git directory structure
  await fs.mkdir(gitDir)
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'info'), { recursive: true })

  // Write HEAD pointing to main branch
  await fs.writeFile(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n')

  // Write main branch
  await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'main'), 'a'.repeat(40) + '\n')

  // Write config
  await fs.writeFile(path.join(gitDir, 'config'), '[core]\n\trepositoryformatversion = 0\n\tbare = false\n')

  return {
    repoPath,
    gitDir,
    cleanup: async () => {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  }
}

// ============================================================================
// SparseManager Tests
// ============================================================================

describe('SparseManager', () => {
  let repoPath: string
  let gitDir: string
  let cleanup: () => Promise<void>
  let manager: SparseManager

  beforeEach(async () => {
    const setup = await createTestRepo()
    repoPath = setup.repoPath
    gitDir = setup.gitDir
    cleanup = setup.cleanup
    manager = new SparseManager(gitDir, repoPath)
  })

  afterEach(async () => {
    await cleanup()
  })

  // ==========================================================================
  // enable Tests
  // ==========================================================================

  describe('enable', () => {
    describe('Basic enable', () => {
      it('should enable sparse checkout', async () => {
        const config = await manager.enable()

        expect(config.enabled).toBe(true)
        expect(config.cone).toBe(true)
        expect(config.sparseIndex).toBe(true)
      })

      it('should create sparse-checkout file', async () => {
        await manager.enable()

        const sparseCheckoutPath = path.join(gitDir, 'info', 'sparse-checkout')
        const stat = await fs.stat(sparseCheckoutPath)
        expect(stat.isFile()).toBe(true)
      })

      it('should write default cone patterns', async () => {
        await manager.enable({ cone: true })

        const patterns = await manager.list()
        expect(patterns).toContain('/*')
        expect(patterns).toContain('!/*/')
      })

      it('should update git config', async () => {
        await manager.enable({ cone: true, sparseIndex: true })

        const configContent = await fs.readFile(path.join(gitDir, 'config'), 'utf8')
        expect(configContent).toContain('sparseCheckout = true')
        expect(configContent).toContain('sparseCheckoutCone = true')
      })
    })

    describe('With options', () => {
      it('should enable with cone mode disabled', async () => {
        const config = await manager.enable({ cone: false })

        expect(config.cone).toBe(false)
      })

      it('should enable with sparse index disabled', async () => {
        const config = await manager.enable({ sparseIndex: false })

        expect(config.sparseIndex).toBe(false)
      })

      it('should enable with initial patterns', async () => {
        const config = await manager.enable({
          cone: true,
          patterns: ['src/', 'lib/']
        })

        expect(config.patterns).toContain('src/')
        expect(config.patterns).toContain('lib/')
      })
    })

    describe('Already enabled', () => {
      it('should fail if already enabled', async () => {
        await manager.enable()

        await expect(
          manager.enable()
        ).rejects.toThrow(SparseError)

        await expect(
          manager.enable()
        ).rejects.toMatchObject({
          code: 'ALREADY_ENABLED'
        })
      })
    })

    describe('Dry run', () => {
      it('should not create files in dry run mode', async () => {
        const config = await manager.enable({ dryRun: true })

        expect(config.enabled).toBe(true)

        // Sparse checkout file should not exist
        const sparseCheckoutPath = path.join(gitDir, 'info', 'sparse-checkout')
        await expect(fs.access(sparseCheckoutPath)).rejects.toThrow()
      })
    })
  })

  // ==========================================================================
  // disable Tests
  // ==========================================================================

  describe('disable', () => {
    describe('Basic disable', () => {
      it('should disable sparse checkout', async () => {
        await manager.enable()
        await manager.disable()

        const config = await manager.getConfig()
        expect(config.enabled).toBe(false)
      })

      it('should remove sparse-checkout file', async () => {
        await manager.enable()
        await manager.disable()

        const sparseCheckoutPath = path.join(gitDir, 'info', 'sparse-checkout')
        await expect(fs.access(sparseCheckoutPath)).rejects.toThrow()
      })

      it('should update git config', async () => {
        await manager.enable()
        await manager.disable()

        const configContent = await fs.readFile(path.join(gitDir, 'config'), 'utf8')
        expect(configContent).not.toContain('sparseCheckout = true')
      })
    })

    describe('Not enabled', () => {
      it('should fail if not enabled', async () => {
        await expect(
          manager.disable()
        ).rejects.toThrow(SparseError)

        await expect(
          manager.disable()
        ).rejects.toMatchObject({
          code: 'NOT_ENABLED'
        })
      })
    })

    describe('Dry run', () => {
      it('should not remove files in dry run mode', async () => {
        await manager.enable()
        await manager.disable({ dryRun: true })

        // Sparse checkout file should still exist
        const sparseCheckoutPath = path.join(gitDir, 'info', 'sparse-checkout')
        const stat = await fs.stat(sparseCheckoutPath)
        expect(stat.isFile()).toBe(true)
      })
    })
  })

  // ==========================================================================
  // add Tests
  // ==========================================================================

  describe('add', () => {
    describe('Basic add', () => {
      it('should add patterns to sparse checkout', async () => {
        await manager.enable()
        const result = await manager.add(['src/', 'lib/'])

        expect(result).toContain('src/')
        expect(result).toContain('lib/')
      })

      it('should preserve existing patterns', async () => {
        await manager.enable({ patterns: ['docs/'] })
        const result = await manager.add(['src/'])

        expect(result).toContain('docs/')
        expect(result).toContain('src/')
      })

      it('should normalize directory paths in cone mode', async () => {
        await manager.enable({ cone: true })
        const result = await manager.add(['src', 'lib'])

        expect(result).toContain('src/')
        expect(result).toContain('lib/')
      })
    })

    describe('Not enabled', () => {
      it('should fail if sparse checkout not enabled', async () => {
        await expect(
          manager.add(['src/'])
        ).rejects.toThrow(SparseError)

        await expect(
          manager.add(['src/'])
        ).rejects.toMatchObject({
          code: 'NOT_ENABLED'
        })
      })
    })

    describe('No patterns', () => {
      it('should fail if no patterns specified', async () => {
        await manager.enable()

        await expect(
          manager.add([])
        ).rejects.toThrow(SparseError)

        await expect(
          manager.add([])
        ).rejects.toMatchObject({
          code: 'NO_PATTERNS'
        })
      })
    })

    describe('Cone mode validation', () => {
      it('should reject wildcards in cone mode', async () => {
        await manager.enable({ cone: true })

        await expect(
          manager.add(['src/*.ts'])
        ).rejects.toThrow(SparseError)

        await expect(
          manager.add(['src/*.ts'])
        ).rejects.toMatchObject({
          code: 'CONE_CONFLICT'
        })
      })
    })

    describe('Dry run', () => {
      it('should not write patterns in dry run mode', async () => {
        await manager.enable()
        const result = await manager.add(['newdir/'], { dryRun: true })

        expect(result).toContain('newdir/')

        // But actual patterns should not include it
        const patterns = await manager.list()
        expect(patterns).not.toContain('newdir/')
      })
    })
  })

  // ==========================================================================
  // set Tests
  // ==========================================================================

  describe('set', () => {
    describe('Basic set', () => {
      it('should replace all patterns', async () => {
        await manager.enable({ patterns: ['old/'] })
        const result = await manager.set(['new/'])

        const patterns = await manager.list()
        expect(patterns).toContain('new/')
        // Default cone patterns should still be there
        expect(patterns).toContain('/*')
      })

      it('should include default cone patterns', async () => {
        await manager.enable({ cone: true })
        const result = await manager.set(['src/'])

        expect(result).toContain('/*')
        expect(result).toContain('!/*/')
        expect(result).toContain('src/')
      })
    })

    describe('Not enabled', () => {
      it('should fail if sparse checkout not enabled', async () => {
        await expect(
          manager.set(['src/'])
        ).rejects.toThrow(SparseError)

        await expect(
          manager.set(['src/'])
        ).rejects.toMatchObject({
          code: 'NOT_ENABLED'
        })
      })
    })

    describe('No patterns', () => {
      it('should fail if no patterns specified', async () => {
        await manager.enable()

        await expect(
          manager.set([])
        ).rejects.toThrow(SparseError)

        await expect(
          manager.set([])
        ).rejects.toMatchObject({
          code: 'NO_PATTERNS'
        })
      })
    })
  })

  // ==========================================================================
  // list Tests
  // ==========================================================================

  describe('list', () => {
    it('should list current patterns', async () => {
      await manager.enable({ patterns: ['src/', 'lib/'] })

      const patterns = await manager.list()

      expect(patterns).toContain('src/')
      expect(patterns).toContain('lib/')
    })

    it('should return empty array when no patterns', async () => {
      const patterns = await manager.list()

      expect(patterns).toEqual([])
    })
  })

  // ==========================================================================
  // status Tests
  // ==========================================================================

  describe('status', () => {
    it('should return disabled status when not enabled', async () => {
      const status = await manager.status()

      expect(status.enabled).toBe(false)
      expect(status.cone).toBe(false)
      expect(status.sparseIndex).toBe(false)
    })

    it('should return enabled status', async () => {
      await manager.enable({ cone: true, sparseIndex: true, patterns: ['src/'] })

      const status = await manager.status()

      expect(status.enabled).toBe(true)
      expect(status.cone).toBe(true)
      expect(status.sparseIndex).toBe(true)
      expect(status.includedDirs).toContain('src/')
    })

    it('should count patterns correctly', async () => {
      await manager.enable({ patterns: ['src/', 'lib/', 'docs/'] })

      const status = await manager.status()

      expect(status.patternCount).toBeGreaterThanOrEqual(3)
    })
  })

  // ==========================================================================
  // getConfig Tests
  // ==========================================================================

  describe('getConfig', () => {
    it('should return current configuration', async () => {
      await manager.enable({ cone: true, sparseIndex: true })

      const config = await manager.getConfig()

      expect(config.enabled).toBe(true)
      expect(config.cone).toBe(true)
      expect(config.sparseIndex).toBe(true)
    })

    it('should return disabled configuration when not enabled', async () => {
      const config = await manager.getConfig()

      expect(config.enabled).toBe(false)
    })
  })

  // ==========================================================================
  // init Tests
  // ==========================================================================

  describe('init', () => {
    it('should enable sparse checkout with cone mode', async () => {
      const config = await manager.init()

      expect(config.enabled).toBe(true)
      expect(config.cone).toBe(true)
      expect(config.sparseIndex).toBe(true)
    })

    it('should add initial patterns', async () => {
      const config = await manager.init(['src/', 'lib/'])

      expect(config.patterns).toContain('src/')
      expect(config.patterns).toContain('lib/')
    })

    it('should not fail if already enabled', async () => {
      await manager.enable()
      const config = await manager.init(['newdir/'])

      // Should still work
      expect(config.enabled).toBe(true)
    })
  })

  // ==========================================================================
  // reapply Tests
  // ==========================================================================

  describe('reapply', () => {
    it('should reapply patterns', async () => {
      await manager.enable({ patterns: ['src/'] })

      const result = await manager.reapply()

      expect(result.success).toBe(true)
    })

    it('should fail if not enabled', async () => {
      await expect(
        manager.reapply()
      ).rejects.toThrow(SparseError)

      await expect(
        manager.reapply()
      ).rejects.toMatchObject({
        code: 'NOT_ENABLED'
      })
    })
  })

  // ==========================================================================
  // matchesPattern Tests
  // ==========================================================================

  describe('matchesPattern', () => {
    it('should match files in included directories (cone mode)', async () => {
      await manager.enable({ cone: true, patterns: ['src/'] })

      const matches = await manager.matchesPattern('src/index.ts')
      expect(matches).toBe(true)
    })

    it('should return true when sparse checkout disabled', async () => {
      const matches = await manager.matchesPattern('any/file.ts')
      expect(matches).toBe(true)
    })
  })

  // ==========================================================================
  // createSparseEntry Tests
  // ==========================================================================

  describe('createSparseEntry', () => {
    it('should create a sparse directory entry', () => {
      const entry = manager.createSparseEntry('external/lib', 'abc123')

      expect(entry.path).toBe('external/lib/')
      expect(entry.mode).toBe(0o040000)
      expect(entry.sha).toBe('abc123')
      expect(entry.isSparseDirectory).toBe(true)
      expect(entry.skipWorktree).toBe(true)
    })

    it('should handle paths ending with /', () => {
      const entry = manager.createSparseEntry('external/lib/', 'abc123')

      expect(entry.path).toBe('external/lib/')
    })
  })

  // ==========================================================================
  // shouldExpandDirectory Tests
  // ==========================================================================

  describe('shouldExpandDirectory', () => {
    it('should expand directories in sparse cone', async () => {
      await manager.enable({ cone: true, sparseIndex: true, patterns: ['src/'] })

      const shouldExpand = await manager.shouldExpandDirectory('src')
      expect(shouldExpand).toBe(true)
    })

    it('should expand all when sparse index disabled', async () => {
      await manager.enable({ cone: true, sparseIndex: false })

      const shouldExpand = await manager.shouldExpandDirectory('any/dir')
      expect(shouldExpand).toBe(true)
    })

    it('should expand all when sparse checkout disabled', async () => {
      const shouldExpand = await manager.shouldExpandDirectory('any/dir')
      expect(shouldExpand).toBe(true)
    })
  })
})

// ============================================================================
// Convenience Function Tests
// ============================================================================

describe('Convenience Functions', () => {
  let repoPath: string
  let gitDir: string
  let cleanup: () => Promise<void>

  beforeEach(async () => {
    const setup = await createTestRepo()
    repoPath = setup.repoPath
    gitDir = setup.gitDir
    cleanup = setup.cleanup
  })

  afterEach(async () => {
    await cleanup()
  })

  describe('enableSparseCheckout', () => {
    it('should enable sparse checkout', async () => {
      const config = await enableSparseCheckout(gitDir, repoPath)

      expect(config.enabled).toBe(true)
    })
  })

  describe('disableSparseCheckout', () => {
    it('should disable sparse checkout', async () => {
      await enableSparseCheckout(gitDir, repoPath)
      await disableSparseCheckout(gitDir, repoPath)

      const status = await getSparseStatus(gitDir, repoPath)
      expect(status.enabled).toBe(false)
    })
  })

  describe('setSparseCheckout', () => {
    it('should set sparse patterns', async () => {
      await enableSparseCheckout(gitDir, repoPath)
      const patterns = await setSparseCheckout(gitDir, repoPath, ['src/', 'lib/'])

      expect(patterns).toContain('src/')
      expect(patterns).toContain('lib/')
    })
  })

  describe('addSparsePatterns', () => {
    it('should add sparse patterns', async () => {
      await enableSparseCheckout(gitDir, repoPath)
      const patterns = await addSparsePatterns(gitDir, repoPath, ['docs/'])

      expect(patterns).toContain('docs/')
    })
  })

  describe('listSparsePatterns', () => {
    it('should list sparse patterns', async () => {
      await enableSparseCheckout(gitDir, repoPath, { patterns: ['src/'] })

      const patterns = await listSparsePatterns(gitDir)

      expect(patterns).toContain('src/')
    })

    it('should return empty array when no patterns', async () => {
      const patterns = await listSparsePatterns(gitDir)

      expect(patterns).toEqual([])
    })
  })

  describe('getSparseStatus', () => {
    it('should get sparse status', async () => {
      await enableSparseCheckout(gitDir, repoPath, { cone: true })

      const status = await getSparseStatus(gitDir, repoPath)

      expect(status.enabled).toBe(true)
      expect(status.cone).toBe(true)
    })
  })

  describe('initSparseCheckout', () => {
    it('should initialize sparse checkout', async () => {
      const config = await initSparseCheckout(gitDir, repoPath, ['src/'])

      expect(config.enabled).toBe(true)
      expect(config.cone).toBe(true)
      expect(config.patterns).toContain('src/')
    })
  })
})
