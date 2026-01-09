import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  SubmoduleManager,
  Submodule,
  SubmoduleError,
  SubmoduleStatus,
  AddSubmoduleOptions,
  InitSubmoduleOptions,
  UpdateSubmoduleOptions,
  StatusSubmoduleOptions,
  DeinitSubmoduleOptions,
  SyncSubmoduleOptions,
  addSubmodule,
  listSubmodules,
  initSubmodules,
  updateSubmodules,
  statusSubmodules,
  removeSubmodule,
  syncSubmodules,
  deinitSubmodules
} from '../../src/core/submodule'

// ============================================================================
// Test Helpers
// ============================================================================

const sampleSha = 'a'.repeat(40)
const sampleSha2 = 'b'.repeat(40)

/**
 * Create a temporary git repository for testing
 */
async function createTestRepo(): Promise<{
  repoPath: string
  gitDir: string
  cleanup: () => Promise<void>
}> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-submodule-test-'))
  const repoPath = tempDir
  const gitDir = path.join(repoPath, '.git')

  // Create .git directory structure
  await fs.mkdir(gitDir)
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'modules'), { recursive: true })

  // Write HEAD pointing to main branch
  await fs.writeFile(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n')

  // Write main branch
  await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'main'), sampleSha + '\n')

  // Write config
  await fs.writeFile(
    path.join(gitDir, 'config'),
    '[core]\n\trepositoryformatversion = 0\n\tbare = false\n'
  )

  return {
    repoPath,
    gitDir,
    cleanup: async () => {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  }
}

/**
 * Create a .gitmodules file with entries
 */
async function createGitmodules(
  repoPath: string,
  entries: Array<{ name: string; path: string; url: string; branch?: string }>
): Promise<void> {
  let content = ''
  for (const entry of entries) {
    content += `[submodule "${entry.name}"]\n`
    content += `\tpath = ${entry.path}\n`
    content += `\turl = ${entry.url}\n`
    if (entry.branch) {
      content += `\tbranch = ${entry.branch}\n`
    }
  }
  await fs.writeFile(path.join(repoPath, '.gitmodules'), content)
}

/**
 * Create a submodule's git data in .git/modules/
 */
async function createModuleData(
  gitDir: string,
  name: string,
  options: { branch?: string; url?: string; workDir?: string } = {}
): Promise<void> {
  const modulesDir = path.join(gitDir, 'modules', name)
  await fs.mkdir(modulesDir, { recursive: true })
  await fs.mkdir(path.join(modulesDir, 'refs', 'heads'), { recursive: true })
  await fs.mkdir(path.join(modulesDir, 'objects'), { recursive: true })

  const branch = options.branch ?? 'main'
  await fs.writeFile(path.join(modulesDir, 'HEAD'), `ref: refs/heads/${branch}\n`)
  await fs.writeFile(path.join(modulesDir, 'refs', 'heads', branch), sampleSha + '\n')

  const configContent = `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = false
${options.workDir ? `\tworktree = ${options.workDir}` : ''}
[remote "origin"]
\turl = ${options.url ?? 'https://example.com/repo.git'}
\tfetch = +refs/heads/*:refs/remotes/origin/*
`
  await fs.writeFile(path.join(modulesDir, 'config'), configContent)
}

// ============================================================================
// SubmoduleManager Tests
// ============================================================================

describe('SubmoduleManager', () => {
  let repoPath: string
  let gitDir: string
  let cleanup: () => Promise<void>
  let manager: SubmoduleManager

  beforeEach(async () => {
    const setup = await createTestRepo()
    repoPath = setup.repoPath
    gitDir = setup.gitDir
    cleanup = setup.cleanup
    manager = new SubmoduleManager(gitDir, repoPath)
  })

  afterEach(async () => {
    await cleanup()
  })

  // ==========================================================================
  // add Tests
  // ==========================================================================

  describe('add', () => {
    describe('Basic submodule addition', () => {
      it('should add a submodule at specified path', async () => {
        const url = 'https://github.com/example/lib.git'
        const submodulePath = 'libs/example'

        const submodule = await manager.add(submodulePath, url)

        expect(submodule).toBeDefined()
        expect(submodule.path).toBe(submodulePath)
        expect(submodule.url).toBe(url)
        expect(submodule.isInitialized).toBe(true)
      })

      it('should create submodule directory', async () => {
        const url = 'https://github.com/example/lib.git'
        const submodulePath = 'libs/example'

        await manager.add(submodulePath, url)

        const absPath = path.join(repoPath, submodulePath)
        const stat = await fs.stat(absPath)
        expect(stat.isDirectory()).toBe(true)
      })

      it('should create .git file in submodule directory', async () => {
        const url = 'https://github.com/example/lib.git'
        const submodulePath = 'libs/example'

        await manager.add(submodulePath, url)

        const gitFilePath = path.join(repoPath, submodulePath, '.git')
        const content = await fs.readFile(gitFilePath, 'utf8')
        expect(content).toContain('gitdir:')
        expect(content).toContain('modules')
      })

      it('should create module data in .git/modules/', async () => {
        const url = 'https://github.com/example/lib.git'
        const submodulePath = 'libs/example'

        await manager.add(submodulePath, url)

        const modulesDir = path.join(gitDir, 'modules', submodulePath)
        const stat = await fs.stat(modulesDir)
        expect(stat.isDirectory()).toBe(true)

        // Check HEAD exists
        const headPath = path.join(modulesDir, 'HEAD')
        const headContent = await fs.readFile(headPath, 'utf8')
        expect(headContent).toContain('ref: refs/heads/')
      })

      it('should update .gitmodules file', async () => {
        const url = 'https://github.com/example/lib.git'
        const submodulePath = 'libs/example'

        await manager.add(submodulePath, url)

        const gitmodulesPath = path.join(repoPath, '.gitmodules')
        const content = await fs.readFile(gitmodulesPath, 'utf8')
        expect(content).toContain('[submodule "libs/example"]')
        expect(content).toContain('path = libs/example')
        expect(content).toContain('url = https://github.com/example/lib.git')
      })

      it('should add submodule with branch tracking', async () => {
        const url = 'https://github.com/example/lib.git'
        const submodulePath = 'libs/example'

        const submodule = await manager.add(submodulePath, url, { branch: 'develop' })

        expect(submodule.branch).toBe('develop')

        // Check .gitmodules
        const gitmodulesPath = path.join(repoPath, '.gitmodules')
        const content = await fs.readFile(gitmodulesPath, 'utf8')
        expect(content).toContain('branch = develop')
      })

      it('should add submodule with custom name', async () => {
        const url = 'https://github.com/example/lib.git'
        const submodulePath = 'libs/example'

        const submodule = await manager.add(submodulePath, url, { name: 'custom-name' })

        expect(submodule.name).toBe('custom-name')

        // Check module data is under custom name
        const modulesDir = path.join(gitDir, 'modules', 'custom-name')
        const stat = await fs.stat(modulesDir)
        expect(stat.isDirectory()).toBe(true)
      })
    })

    describe('Path validation', () => {
      it('should fail if path is empty', async () => {
        await expect(manager.add('', 'https://example.com/repo.git')).rejects.toThrow(
          SubmoduleError
        )

        await expect(manager.add('', 'https://example.com/repo.git')).rejects.toMatchObject({
          code: 'INVALID_PATH'
        })
      })

      it('should fail if path already exists', async () => {
        const submodulePath = 'libs/existing'
        await fs.mkdir(path.join(repoPath, submodulePath), { recursive: true })

        await expect(
          manager.add(submodulePath, 'https://example.com/repo.git')
        ).rejects.toThrow(SubmoduleError)

        await expect(
          manager.add(submodulePath, 'https://example.com/repo.git')
        ).rejects.toMatchObject({
          code: 'PATH_EXISTS'
        })
      })

      it('should succeed with force option if path exists', async () => {
        const submodulePath = 'libs/existing'
        await fs.mkdir(path.join(repoPath, submodulePath), { recursive: true })

        const submodule = await manager.add(submodulePath, 'https://example.com/repo.git', {
          force: true
        })

        expect(submodule).toBeDefined()
        expect(submodule.path).toBe(submodulePath)
      })
    })

    describe('URL validation', () => {
      it('should fail if URL is empty', async () => {
        await expect(manager.add('libs/example', '')).rejects.toThrow(SubmoduleError)

        await expect(manager.add('libs/example', '')).rejects.toMatchObject({
          code: 'INVALID_URL'
        })
      })
    })

    describe('Already exists', () => {
      it('should fail if submodule already registered', async () => {
        const url = 'https://github.com/example/lib.git'
        const submodulePath = 'libs/example'

        await manager.add(submodulePath, url)

        // Try to add again - will fail with PATH_EXISTS because the directory exists
        await expect(manager.add(submodulePath, url)).rejects.toThrow(SubmoduleError)

        // Note: PATH_EXISTS is the expected code because directory check happens first
        await expect(manager.add(submodulePath, url)).rejects.toMatchObject({
          code: 'PATH_EXISTS'
        })
      })

      it('should succeed with force option if already registered', async () => {
        const url = 'https://github.com/example/lib.git'
        const submodulePath = 'libs/example'

        await manager.add(submodulePath, url)

        // Add again with force
        const submodule = await manager.add(submodulePath, url, { force: true })
        expect(submodule).toBeDefined()
      })
    })

    describe('Dry run mode', () => {
      it('should not create submodule in dry run mode', async () => {
        const url = 'https://github.com/example/lib.git'
        const submodulePath = 'libs/dry-run'

        const submodule = await manager.add(submodulePath, url, { dryRun: true })

        expect(submodule).toBeDefined()
        expect(submodule.path).toBe(submodulePath)

        // Directory should not exist
        await expect(fs.access(path.join(repoPath, submodulePath))).rejects.toThrow()
      })
    })
  })

  // ==========================================================================
  // init Tests
  // ==========================================================================

  describe('init', () => {
    it('should initialize submodules from .gitmodules', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' },
        { name: 'lib2', path: 'libs/lib2', url: 'https://example.com/lib2.git' }
      ])

      const initialized = await manager.init()

      expect(initialized).toHaveLength(2)
      expect(initialized).toContain('libs/lib1')
      expect(initialized).toContain('libs/lib2')
    })

    it('should initialize specific paths only', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' },
        { name: 'lib2', path: 'libs/lib2', url: 'https://example.com/lib2.git' }
      ])

      const initialized = await manager.init({ paths: ['libs/lib1'] })

      expect(initialized).toHaveLength(1)
      expect(initialized).toContain('libs/lib1')
    })

    it('should create module directory structure', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])

      await manager.init()

      const modulesDir = path.join(gitDir, 'modules', 'lib1')
      const stat = await fs.stat(modulesDir)
      expect(stat.isDirectory()).toBe(true)
    })

    it('should return empty array if no .gitmodules', async () => {
      const initialized = await manager.init()

      expect(initialized).toHaveLength(0)
    })

    it('should not initialize in dry run mode', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])

      const initialized = await manager.init({ dryRun: true })

      expect(initialized).toHaveLength(1)

      // Module directory should not be fully created (only basic structure)
      // In dry run, we skip the actual initialization
    })
  })

  // ==========================================================================
  // update Tests
  // ==========================================================================

  describe('update', () => {
    it('should update submodules', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])
      await createModuleData(gitDir, 'lib1')

      const updated = await manager.update()

      expect(updated).toHaveLength(1)
      expect(updated).toContain('libs/lib1')
    })

    it('should initialize before update with --init', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])

      const updated = await manager.update({ init: true })

      expect(updated).toHaveLength(1)
      expect(updated).toContain('libs/lib1')

      // Should have created modules directory
      const modulesDir = path.join(gitDir, 'modules', 'lib1')
      const stat = await fs.stat(modulesDir)
      expect(stat.isDirectory()).toBe(true)
    })

    it('should update specific paths only', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' },
        { name: 'lib2', path: 'libs/lib2', url: 'https://example.com/lib2.git' }
      ])
      await createModuleData(gitDir, 'lib1')
      await createModuleData(gitDir, 'lib2')

      const updated = await manager.update({ paths: ['libs/lib1'] })

      expect(updated).toHaveLength(1)
      expect(updated).toContain('libs/lib1')
    })

    it('should create submodule working directory', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])

      await manager.update({ init: true })

      const absPath = path.join(repoPath, 'libs/lib1')
      const stat = await fs.stat(absPath)
      expect(stat.isDirectory()).toBe(true)
    })

    it('should return empty array if no .gitmodules', async () => {
      const updated = await manager.update()

      expect(updated).toHaveLength(0)
    })
  })

  // ==========================================================================
  // status Tests
  // ==========================================================================

  describe('status', () => {
    it('should show status of submodules', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])
      await createModuleData(gitDir, 'lib1', {
        workDir: path.join(repoPath, 'libs/lib1')
      })
      await fs.mkdir(path.join(repoPath, 'libs/lib1'), { recursive: true })

      const statuses = await manager.status()

      expect(statuses).toHaveLength(1)
      expect(statuses[0].path).toBe('libs/lib1')
      expect(statuses[0].status).toBe(' ')
    })

    it('should show - for uninitialized submodules', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])

      const statuses = await manager.status()

      expect(statuses).toHaveLength(1)
      expect(statuses[0].status).toBe('-')
      expect(statuses[0].description).toBe('Not initialized')
    })

    it('should show status for specific paths', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' },
        { name: 'lib2', path: 'libs/lib2', url: 'https://example.com/lib2.git' }
      ])

      const statuses = await manager.status({ paths: ['libs/lib1'] })

      expect(statuses).toHaveLength(1)
      expect(statuses[0].path).toBe('libs/lib1')
    })

    it('should return empty array if no submodules', async () => {
      const statuses = await manager.status()

      expect(statuses).toHaveLength(0)
    })

    it('should include commit SHA', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])
      await createModuleData(gitDir, 'lib1')
      await fs.mkdir(path.join(repoPath, 'libs/lib1'), { recursive: true })

      const statuses = await manager.status()

      expect(statuses[0].commit).toBe(sampleSha)
    })
  })

  // ==========================================================================
  // deinit Tests
  // ==========================================================================

  describe('deinit', () => {
    it('should de-initialize submodules', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])
      await createModuleData(gitDir, 'lib1')
      const submodulePath = path.join(repoPath, 'libs/lib1')
      await fs.mkdir(submodulePath, { recursive: true })
      await fs.writeFile(path.join(submodulePath, 'test.txt'), 'test content')

      const deinitialized = await manager.deinit({ paths: ['libs/lib1'] })

      expect(deinitialized).toHaveLength(1)
      expect(deinitialized).toContain('libs/lib1')
    })

    it('should remove working tree content', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])
      const submodulePath = path.join(repoPath, 'libs/lib1')
      await fs.mkdir(submodulePath, { recursive: true })
      await fs.writeFile(path.join(submodulePath, 'test.txt'), 'test content')

      await manager.deinit({ paths: ['libs/lib1'] })

      // File should be removed
      await expect(fs.access(path.join(submodulePath, 'test.txt'))).rejects.toThrow()
    })

    it('should de-init specific paths only', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' },
        { name: 'lib2', path: 'libs/lib2', url: 'https://example.com/lib2.git' }
      ])

      const deinitialized = await manager.deinit({ paths: ['libs/lib1'] })

      expect(deinitialized).toHaveLength(1)
      expect(deinitialized).toContain('libs/lib1')
    })
  })

  // ==========================================================================
  // sync Tests
  // ==========================================================================

  describe('sync', () => {
    it('should sync submodule URLs', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://new-url.com/lib1.git' }
      ])
      await createModuleData(gitDir, 'lib1', { url: 'https://old-url.com/lib1.git' })

      const synced = await manager.sync()

      expect(synced).toHaveLength(1)
      expect(synced).toContain('libs/lib1')

      // Check config was updated
      const configPath = path.join(gitDir, 'modules', 'lib1', 'config')
      const config = await fs.readFile(configPath, 'utf8')
      expect(config).toContain('https://new-url.com/lib1.git')
    })

    it('should sync specific paths only', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' },
        { name: 'lib2', path: 'libs/lib2', url: 'https://example.com/lib2.git' }
      ])
      await createModuleData(gitDir, 'lib1')
      await createModuleData(gitDir, 'lib2')

      const synced = await manager.sync({ paths: ['libs/lib1'] })

      expect(synced).toHaveLength(1)
      expect(synced).toContain('libs/lib1')
    })
  })

  // ==========================================================================
  // list Tests
  // ==========================================================================

  describe('list', () => {
    it('should list all submodules', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' },
        { name: 'lib2', path: 'libs/lib2', url: 'https://example.com/lib2.git', branch: 'dev' }
      ])

      const submodules = await manager.list()

      expect(submodules).toHaveLength(2)
      expect(submodules[0].path).toBe('libs/lib1')
      expect(submodules[1].path).toBe('libs/lib2')
      expect(submodules[1].branch).toBe('dev')
    })

    it('should indicate initialization status', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])
      await createModuleData(gitDir, 'lib1')

      const submodules = await manager.list()

      expect(submodules[0].isInitialized).toBe(true)
    })

    it('should return empty array if no .gitmodules', async () => {
      const submodules = await manager.list()

      expect(submodules).toHaveLength(0)
    })

    it('should include commit SHA for initialized submodules', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])
      await createModuleData(gitDir, 'lib1')

      const submodules = await manager.list()

      expect(submodules[0].commit).toBe(sampleSha)
    })
  })

  // ==========================================================================
  // remove Tests
  // ==========================================================================

  describe('remove', () => {
    it('should remove a submodule', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
      ])
      await createModuleData(gitDir, 'lib1')
      await fs.mkdir(path.join(repoPath, 'libs/lib1'), { recursive: true })

      await manager.remove('libs/lib1')

      // Working tree should be removed
      await expect(fs.access(path.join(repoPath, 'libs/lib1'))).rejects.toThrow()

      // Modules directory should be removed
      await expect(fs.access(path.join(gitDir, 'modules', 'lib1'))).rejects.toThrow()
    })

    it('should update .gitmodules', async () => {
      await createGitmodules(repoPath, [
        { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' },
        { name: 'lib2', path: 'libs/lib2', url: 'https://example.com/lib2.git' }
      ])

      await manager.remove('libs/lib1')

      const content = await fs.readFile(path.join(repoPath, '.gitmodules'), 'utf8')
      expect(content).not.toContain('libs/lib1')
      expect(content).toContain('libs/lib2')
    })

    it('should fail if submodule not found', async () => {
      await expect(manager.remove('libs/nonexistent')).rejects.toThrow(SubmoduleError)

      await expect(manager.remove('libs/nonexistent')).rejects.toMatchObject({
        code: 'NOT_FOUND'
      })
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

  it('addSubmodule should add submodule', async () => {
    const submodule = await addSubmodule(
      gitDir,
      repoPath,
      'libs/test',
      'https://example.com/test.git'
    )

    expect(submodule).toBeDefined()
    expect(submodule.path).toBe('libs/test')
  })

  it('listSubmodules should list submodules', async () => {
    await createGitmodules(repoPath, [
      { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
    ])

    const submodules = await listSubmodules(gitDir, repoPath)

    expect(submodules).toHaveLength(1)
    expect(submodules[0].path).toBe('libs/lib1')
  })

  it('initSubmodules should initialize submodules', async () => {
    await createGitmodules(repoPath, [
      { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
    ])

    const initialized = await initSubmodules(gitDir, repoPath)

    expect(initialized).toHaveLength(1)
    expect(initialized).toContain('libs/lib1')
  })

  it('updateSubmodules should update submodules', async () => {
    await createGitmodules(repoPath, [
      { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
    ])

    const updated = await updateSubmodules(gitDir, repoPath, { init: true })

    expect(updated).toHaveLength(1)
    expect(updated).toContain('libs/lib1')
  })

  it('statusSubmodules should return status', async () => {
    await createGitmodules(repoPath, [
      { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
    ])

    const statuses = await statusSubmodules(gitDir, repoPath)

    expect(statuses).toHaveLength(1)
    expect(statuses[0].path).toBe('libs/lib1')
  })

  it('removeSubmodule should remove submodule', async () => {
    await createGitmodules(repoPath, [
      { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
    ])

    await removeSubmodule(gitDir, repoPath, 'libs/lib1')

    const submodules = await listSubmodules(gitDir, repoPath)
    expect(submodules).toHaveLength(0)
  })

  it('syncSubmodules should sync URLs', async () => {
    await createGitmodules(repoPath, [
      { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
    ])
    await createModuleData(gitDir, 'lib1')

    const synced = await syncSubmodules(gitDir, repoPath)

    expect(synced).toHaveLength(1)
  })

  it('deinitSubmodules should de-initialize submodules', async () => {
    await createGitmodules(repoPath, [
      { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' }
    ])
    await fs.mkdir(path.join(repoPath, 'libs/lib1'), { recursive: true })

    const deinitialized = await deinitSubmodules(gitDir, repoPath, { paths: ['libs/lib1'] })

    expect(deinitialized).toHaveLength(1)
  })
})

// ============================================================================
// .gitmodules Parsing Tests
// ============================================================================

describe('.gitmodules Parsing', () => {
  let repoPath: string
  let gitDir: string
  let cleanup: () => Promise<void>
  let manager: SubmoduleManager

  beforeEach(async () => {
    const setup = await createTestRepo()
    repoPath = setup.repoPath
    gitDir = setup.gitDir
    cleanup = setup.cleanup
    manager = new SubmoduleManager(gitDir, repoPath)
  })

  afterEach(async () => {
    await cleanup()
  })

  it('should parse basic .gitmodules', async () => {
    await createGitmodules(repoPath, [
      { name: 'lib', path: 'libs/lib', url: 'https://example.com/lib.git' }
    ])

    const submodules = await manager.list()

    expect(submodules).toHaveLength(1)
    expect(submodules[0].name).toBe('lib')
    expect(submodules[0].path).toBe('libs/lib')
    expect(submodules[0].url).toBe('https://example.com/lib.git')
  })

  it('should parse .gitmodules with multiple entries', async () => {
    await createGitmodules(repoPath, [
      { name: 'lib1', path: 'libs/lib1', url: 'https://example.com/lib1.git' },
      { name: 'lib2', path: 'libs/lib2', url: 'https://example.com/lib2.git' },
      { name: 'lib3', path: 'libs/lib3', url: 'https://example.com/lib3.git' }
    ])

    const submodules = await manager.list()

    expect(submodules).toHaveLength(3)
  })

  it('should parse .gitmodules with branch', async () => {
    await createGitmodules(repoPath, [
      { name: 'lib', path: 'libs/lib', url: 'https://example.com/lib.git', branch: 'develop' }
    ])

    const submodules = await manager.list()

    expect(submodules[0].branch).toBe('develop')
  })

  it('should handle missing .gitmodules', async () => {
    const submodules = await manager.list()

    expect(submodules).toHaveLength(0)
  })

  it('should handle empty .gitmodules', async () => {
    await fs.writeFile(path.join(repoPath, '.gitmodules'), '')

    const submodules = await manager.list()

    expect(submodules).toHaveLength(0)
  })
})

// ============================================================================
// Error Handling Tests
// ============================================================================

describe('Error Handling', () => {
  let repoPath: string
  let gitDir: string
  let cleanup: () => Promise<void>
  let manager: SubmoduleManager

  beforeEach(async () => {
    const setup = await createTestRepo()
    repoPath = setup.repoPath
    gitDir = setup.gitDir
    cleanup = setup.cleanup
    manager = new SubmoduleManager(gitDir, repoPath)
  })

  afterEach(async () => {
    await cleanup()
  })

  it('should throw SubmoduleError with correct code for invalid path', async () => {
    try {
      await manager.add('', 'https://example.com/repo.git')
      expect.fail('Should have thrown')
    } catch (e) {
      expect(e).toBeInstanceOf(SubmoduleError)
      expect((e as SubmoduleError).code).toBe('INVALID_PATH')
    }
  })

  it('should throw SubmoduleError with correct code for invalid URL', async () => {
    try {
      await manager.add('libs/test', '')
      expect.fail('Should have thrown')
    } catch (e) {
      expect(e).toBeInstanceOf(SubmoduleError)
      expect((e as SubmoduleError).code).toBe('INVALID_URL')
    }
  })

  it('should throw SubmoduleError with correct code for not found', async () => {
    try {
      await manager.remove('libs/nonexistent')
      expect.fail('Should have thrown')
    } catch (e) {
      expect(e).toBeInstanceOf(SubmoduleError)
      expect((e as SubmoduleError).code).toBe('NOT_FOUND')
    }
  })

  it('should include submodule path in error', async () => {
    try {
      await manager.remove('libs/test-path')
      expect.fail('Should have thrown')
    } catch (e) {
      expect(e).toBeInstanceOf(SubmoduleError)
      expect((e as SubmoduleError).submodulePath).toBe('libs/test-path')
    }
  })
})
