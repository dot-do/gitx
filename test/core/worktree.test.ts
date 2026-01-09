import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  WorktreeManager,
  Worktree,
  WorktreeError,
  AddWorktreeOptions,
  RemoveWorktreeOptions,
  PruneWorktreesOptions,
  LockWorktreeOptions,
  MoveWorktreeOptions,
  addWorktree,
  listWorktrees,
  removeWorktree,
  pruneWorktrees,
  lockWorktree,
  unlockWorktree,
  moveWorktree
} from '../../src/core/worktree'

// ============================================================================
// Test Helpers
// ============================================================================

const sampleSha = 'a'.repeat(40)
const sampleSha2 = 'b'.repeat(40)
const sampleSha3 = 'c'.repeat(40)

/**
 * Create a temporary git repository for testing
 */
async function createTestRepo(): Promise<{ repoPath: string; gitDir: string; cleanup: () => Promise<void> }> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-worktree-test-'))
  const repoPath = tempDir
  const gitDir = path.join(repoPath, '.git')

  // Create .git directory structure
  await fs.mkdir(gitDir)
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects'), { recursive: true })

  // Write HEAD pointing to main branch
  await fs.writeFile(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n')

  // Write main branch
  await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'main'), sampleSha + '\n')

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

/**
 * Create an additional branch in the test repo
 */
async function createBranch(gitDir: string, name: string, sha: string = sampleSha): Promise<void> {
  const branchPath = path.join(gitDir, 'refs', 'heads', name)
  await fs.mkdir(path.dirname(branchPath), { recursive: true })
  await fs.writeFile(branchPath, sha + '\n')
}

// ============================================================================
// WorktreeManager Tests
// ============================================================================

describe('WorktreeManager', () => {
  let repoPath: string
  let gitDir: string
  let cleanup: () => Promise<void>
  let manager: WorktreeManager

  beforeEach(async () => {
    const setup = await createTestRepo()
    repoPath = setup.repoPath
    gitDir = setup.gitDir
    cleanup = setup.cleanup
    manager = new WorktreeManager(gitDir, repoPath)
  })

  afterEach(async () => {
    await cleanup()
  })

  // ==========================================================================
  // list Tests
  // ==========================================================================

  describe('list', () => {
    describe('Main worktree', () => {
      it('should list the main worktree', async () => {
        const worktrees = await manager.list()

        expect(worktrees).toBeDefined()
        expect(Array.isArray(worktrees)).toBe(true)
        expect(worktrees.length).toBeGreaterThanOrEqual(1)
      })

      it('should mark main worktree as isMain', async () => {
        const worktrees = await manager.list()
        const main = worktrees.find(wt => wt.isMain)

        expect(main).toBeDefined()
        expect(main?.isMain).toBe(true)
      })

      it('should include path for main worktree', async () => {
        const worktrees = await manager.list()
        const main = worktrees.find(wt => wt.isMain)

        expect(main?.path).toBe(repoPath)
      })

      it('should include HEAD sha for main worktree', async () => {
        const worktrees = await manager.list()
        const main = worktrees.find(wt => wt.isMain)

        expect(main?.head).toBe(sampleSha)
      })

      it('should include branch for main worktree', async () => {
        const worktrees = await manager.list()
        const main = worktrees.find(wt => wt.isMain)

        expect(main?.branch).toBe('refs/heads/main')
      })

      it('should detect detached HEAD in main worktree', async () => {
        // Set HEAD to detached state
        await fs.writeFile(path.join(gitDir, 'HEAD'), sampleSha + '\n')

        const worktrees = await manager.list()
        const main = worktrees.find(wt => wt.isMain)

        expect(main?.isDetached).toBe(true)
        expect(main?.branch).toBeUndefined()
      })
    })

    describe('Linked worktrees', () => {
      it('should list linked worktrees', async () => {
        // Create a linked worktree manually
        const wtPath = path.join(repoPath, '..', 'linked-wt')
        await fs.mkdir(wtPath, { recursive: true })

        const wtMetaDir = path.join(gitDir, 'worktrees', 'linked-wt')
        await fs.mkdir(wtMetaDir, { recursive: true })
        await fs.writeFile(path.join(wtMetaDir, 'HEAD'), 'ref: refs/heads/main\n')
        await fs.writeFile(path.join(wtMetaDir, 'gitdir'), `${wtPath}/.git\n`)

        const worktrees = await manager.list()

        expect(worktrees.length).toBe(2)
        const linked = worktrees.find(wt => !wt.isMain)
        expect(linked).toBeDefined()
        expect(linked?.path).toBe(wtPath)

        await fs.rm(wtPath, { recursive: true, force: true })
      })

      it('should detect prunable worktrees', async () => {
        // Create worktree metadata for non-existent path
        const wtMetaDir = path.join(gitDir, 'worktrees', 'prunable-wt')
        await fs.mkdir(wtMetaDir, { recursive: true })
        await fs.writeFile(path.join(wtMetaDir, 'HEAD'), sampleSha + '\n')
        await fs.writeFile(path.join(wtMetaDir, 'gitdir'), '/nonexistent/path/.git\n')

        const worktrees = await manager.list({ prunableOnly: true })

        expect(worktrees.length).toBe(1)
        expect(worktrees[0].isPrunable).toBe(true)
      })

      it('should detect locked worktrees', async () => {
        // Create a locked worktree
        const wtPath = path.join(repoPath, '..', 'locked-wt')
        await fs.mkdir(wtPath, { recursive: true })

        const wtMetaDir = path.join(gitDir, 'worktrees', 'locked-wt')
        await fs.mkdir(wtMetaDir, { recursive: true })
        await fs.writeFile(path.join(wtMetaDir, 'HEAD'), sampleSha + '\n')
        await fs.writeFile(path.join(wtMetaDir, 'gitdir'), `${wtPath}/.git\n`)
        await fs.writeFile(path.join(wtMetaDir, 'locked'), 'On USB drive')

        const worktrees = await manager.list({ lockedOnly: true })

        expect(worktrees.length).toBe(1)
        expect(worktrees[0].isLocked).toBe(true)
        expect(worktrees[0].lockReason).toBe('On USB drive')

        await fs.rm(wtPath, { recursive: true, force: true })
      })
    })
  })

  // ==========================================================================
  // add Tests
  // ==========================================================================

  describe('add', () => {
    describe('Basic worktree creation', () => {
      it('should create a worktree at specified path', async () => {
        await createBranch(gitDir, 'feature')
        const wtPath = path.join(repoPath, '..', 'new-worktree')

        const worktree = await manager.add(wtPath, { branch: 'feature' })

        expect(worktree).toBeDefined()
        expect(worktree.path).toBe(wtPath)
        expect(worktree.branch).toBe('refs/heads/feature')
        expect(worktree.isMain).toBe(false)

        // Verify directory was created
        const stat = await fs.stat(wtPath)
        expect(stat.isDirectory()).toBe(true)

        await fs.rm(wtPath, { recursive: true, force: true })
      })

      it('should create worktree with detached HEAD', async () => {
        const wtPath = path.join(repoPath, '..', 'detached-wt')

        const worktree = await manager.add(wtPath, {
          detach: true,
          startPoint: sampleSha
        })

        expect(worktree.isDetached).toBe(true)
        expect(worktree.branch).toBeUndefined()
        expect(worktree.head).toBe(sampleSha)

        await fs.rm(wtPath, { recursive: true, force: true })
      })

      it('should create worktree with new branch', async () => {
        const wtPath = path.join(repoPath, '..', 'new-branch-wt')

        const worktree = await manager.add(wtPath, {
          newBranch: 'feature/new'
        })

        expect(worktree.branch).toBe('refs/heads/feature/new')

        // Verify branch was created
        const branchContent = await fs.readFile(
          path.join(gitDir, 'refs', 'heads', 'feature', 'new'),
          'utf8'
        )
        expect(branchContent.trim()).toBe(sampleSha)

        await fs.rm(wtPath, { recursive: true, force: true })
      })

      it('should create worktree with locked state', async () => {
        await createBranch(gitDir, 'locked-branch')
        const wtPath = path.join(repoPath, '..', 'locked-wt')

        const worktree = await manager.add(wtPath, {
          branch: 'locked-branch',
          lock: true,
          lockReason: 'On removable media'
        })

        expect(worktree.isLocked).toBe(true)
        expect(worktree.lockReason).toBe('On removable media')

        await fs.rm(wtPath, { recursive: true, force: true })
      })

      it('should create worktree metadata in .git/worktrees', async () => {
        await createBranch(gitDir, 'meta-test')
        const wtPath = path.join(repoPath, '..', 'meta-wt')

        await manager.add(wtPath, { branch: 'meta-test' })

        const metaDir = path.join(gitDir, 'worktrees', 'meta-wt')
        const metaStat = await fs.stat(metaDir)
        expect(metaStat.isDirectory()).toBe(true)

        // Check HEAD file
        const headContent = await fs.readFile(path.join(metaDir, 'HEAD'), 'utf8')
        expect(headContent).toBe('ref: refs/heads/meta-test\n')

        // Check gitdir file
        const gitdirContent = await fs.readFile(path.join(metaDir, 'gitdir'), 'utf8')
        expect(gitdirContent.trim()).toBe(`${wtPath}/.git`)

        await fs.rm(wtPath, { recursive: true, force: true })
      })

      it('should create .git file in worktree pointing to metadata', async () => {
        await createBranch(gitDir, 'git-file-test')
        const wtPath = path.join(repoPath, '..', 'git-file-wt')

        await manager.add(wtPath, { branch: 'git-file-test' })

        const gitFileContent = await fs.readFile(path.join(wtPath, '.git'), 'utf8')
        expect(gitFileContent).toContain('gitdir:')
        expect(gitFileContent).toContain(path.join(gitDir, 'worktrees', 'git-file-wt'))

        await fs.rm(wtPath, { recursive: true, force: true })
      })
    })

    describe('Path already exists', () => {
      it('should fail if path already exists', async () => {
        const wtPath = path.join(repoPath, '..', 'existing-path')
        await fs.mkdir(wtPath, { recursive: true })

        await expect(
          manager.add(wtPath)
        ).rejects.toThrow(WorktreeError)

        await expect(
          manager.add(wtPath)
        ).rejects.toMatchObject({
          code: 'PATH_EXISTS'
        })

        await fs.rm(wtPath, { recursive: true, force: true })
      })

      it('should succeed with force option if path exists', async () => {
        const wtPath = path.join(repoPath, '..', 'force-path')
        await fs.mkdir(wtPath, { recursive: true })

        const worktree = await manager.add(wtPath, { force: true })

        expect(worktree).toBeDefined()
        expect(worktree.path).toBe(wtPath)

        await fs.rm(wtPath, { recursive: true, force: true })
      })
    })

    describe('Branch already checked out', () => {
      it('should fail if branch is already checked out', async () => {
        // main is already checked out in main worktree
        const wtPath = path.join(repoPath, '..', 'same-branch-wt')

        await expect(
          manager.add(wtPath, { branch: 'main' })
        ).rejects.toThrow(WorktreeError)

        await expect(
          manager.add(wtPath, { branch: 'main' })
        ).rejects.toMatchObject({
          code: 'BRANCH_IN_USE'
        })
      })

      it('should succeed with force option if branch is checked out', async () => {
        const wtPath = path.join(repoPath, '..', 'force-branch-wt')

        const worktree = await manager.add(wtPath, {
          branch: 'main',
          force: true
        })

        expect(worktree).toBeDefined()
        expect(worktree.branch).toBe('refs/heads/main')

        await fs.rm(wtPath, { recursive: true, force: true })
      })
    })

    describe('Invalid paths', () => {
      it('should fail if path is empty', async () => {
        await expect(
          manager.add('')
        ).rejects.toThrow(WorktreeError)

        await expect(
          manager.add('')
        ).rejects.toMatchObject({
          code: 'INVALID_PATH'
        })
      })
    })

    describe('Dry run mode', () => {
      it('should not create worktree in dry run mode', async () => {
        await createBranch(gitDir, 'dry-run-branch')
        const wtPath = path.join(repoPath, '..', 'dry-run-wt')

        const worktree = await manager.add(wtPath, {
          branch: 'dry-run-branch',
          dryRun: true
        })

        expect(worktree).toBeDefined()
        expect(worktree.path).toBe(wtPath)

        // Directory should not exist
        await expect(fs.access(wtPath)).rejects.toThrow()
      })

      it('should validate in dry run mode', async () => {
        await expect(
          manager.add('', { dryRun: true })
        ).rejects.toThrow(WorktreeError)
      })
    })
  })

  // ==========================================================================
  // remove Tests
  // ==========================================================================

  describe('remove', () => {
    describe('Basic removal', () => {
      it('should remove a worktree', async () => {
        await createBranch(gitDir, 'to-remove')
        const wtPath = path.join(repoPath, '..', 'remove-wt')
        await manager.add(wtPath, { branch: 'to-remove' })

        await manager.remove(wtPath)

        // Verify worktree is gone
        await expect(fs.access(wtPath)).rejects.toThrow()

        // Verify metadata is gone
        const metaDir = path.join(gitDir, 'worktrees', 'remove-wt')
        await expect(fs.access(metaDir)).rejects.toThrow()
      })

      it('should remove worktree metadata', async () => {
        await createBranch(gitDir, 'meta-remove')
        const wtPath = path.join(repoPath, '..', 'meta-remove-wt')
        await manager.add(wtPath, { branch: 'meta-remove' })

        await manager.remove(wtPath)

        const metaDir = path.join(gitDir, 'worktrees', 'meta-remove-wt')
        await expect(fs.access(metaDir)).rejects.toThrow()
      })
    })

    describe('Worktree not found', () => {
      it('should fail if worktree does not exist', async () => {
        const wtPath = path.join(repoPath, '..', 'nonexistent-wt')

        await expect(
          manager.remove(wtPath)
        ).rejects.toThrow(WorktreeError)

        await expect(
          manager.remove(wtPath)
        ).rejects.toMatchObject({
          code: 'NOT_FOUND'
        })
      })
    })

    describe('Cannot remove main worktree', () => {
      it('should fail if trying to remove main worktree', async () => {
        await expect(
          manager.remove(repoPath)
        ).rejects.toThrow(WorktreeError)

        await expect(
          manager.remove(repoPath)
        ).rejects.toMatchObject({
          code: 'MAIN_WORKTREE'
        })
      })
    })

    describe('Locked worktrees', () => {
      it('should fail if worktree is locked', async () => {
        await createBranch(gitDir, 'locked-remove')
        const wtPath = path.join(repoPath, '..', 'locked-remove-wt')
        await manager.add(wtPath, {
          branch: 'locked-remove',
          lock: true,
          lockReason: 'Test lock'
        })

        await expect(
          manager.remove(wtPath)
        ).rejects.toThrow(WorktreeError)

        await expect(
          manager.remove(wtPath)
        ).rejects.toMatchObject({
          code: 'LOCKED'
        })

        // Cleanup
        await manager.remove(wtPath, { force: true })
      })

      it('should remove locked worktree with force option', async () => {
        await createBranch(gitDir, 'force-unlock')
        const wtPath = path.join(repoPath, '..', 'force-unlock-wt')
        await manager.add(wtPath, {
          branch: 'force-unlock',
          lock: true
        })

        await manager.remove(wtPath, { force: true })

        await expect(fs.access(wtPath)).rejects.toThrow()
      })
    })

    describe('Dry run mode', () => {
      it('should not remove worktree in dry run mode', async () => {
        await createBranch(gitDir, 'dry-remove')
        const wtPath = path.join(repoPath, '..', 'dry-remove-wt')
        await manager.add(wtPath, { branch: 'dry-remove' })

        await manager.remove(wtPath, { dryRun: true })

        // Worktree should still exist
        const stat = await fs.stat(wtPath)
        expect(stat.isDirectory()).toBe(true)

        // Cleanup
        await manager.remove(wtPath)
      })
    })
  })

  // ==========================================================================
  // prune Tests
  // ==========================================================================

  describe('prune', () => {
    describe('Basic pruning', () => {
      it('should prune stale worktree metadata', async () => {
        // Create worktree metadata for non-existent path
        const wtMetaDir = path.join(gitDir, 'worktrees', 'stale-wt')
        await fs.mkdir(wtMetaDir, { recursive: true })
        await fs.writeFile(path.join(wtMetaDir, 'HEAD'), sampleSha + '\n')
        await fs.writeFile(path.join(wtMetaDir, 'gitdir'), '/nonexistent/path/.git\n')

        const pruned = await manager.prune()

        expect(pruned.length).toBe(1)
        expect(pruned[0]).toBe('/nonexistent/path')

        // Metadata should be gone
        await expect(fs.access(wtMetaDir)).rejects.toThrow()
      })

      it('should not prune valid worktrees', async () => {
        await createBranch(gitDir, 'valid-wt')
        const wtPath = path.join(repoPath, '..', 'valid-wt')
        await manager.add(wtPath, { branch: 'valid-wt' })

        const pruned = await manager.prune()

        expect(pruned.length).toBe(0)

        // Cleanup
        await manager.remove(wtPath)
      })

      it('should not prune locked worktrees by default', async () => {
        // Create locked stale worktree metadata
        const wtMetaDir = path.join(gitDir, 'worktrees', 'locked-stale-wt')
        await fs.mkdir(wtMetaDir, { recursive: true })
        await fs.writeFile(path.join(wtMetaDir, 'HEAD'), sampleSha + '\n')
        await fs.writeFile(path.join(wtMetaDir, 'gitdir'), '/nonexistent/locked-path/.git\n')
        await fs.writeFile(path.join(wtMetaDir, 'locked'), 'Test lock')

        const pruned = await manager.prune()

        expect(pruned.length).toBe(0)

        // Cleanup
        await fs.rm(wtMetaDir, { recursive: true, force: true })
      })

      it('should prune locked worktrees with force option', async () => {
        // Create locked stale worktree metadata
        const wtMetaDir = path.join(gitDir, 'worktrees', 'force-locked-wt')
        await fs.mkdir(wtMetaDir, { recursive: true })
        await fs.writeFile(path.join(wtMetaDir, 'HEAD'), sampleSha + '\n')
        await fs.writeFile(path.join(wtMetaDir, 'gitdir'), '/nonexistent/force-locked-path/.git\n')
        await fs.writeFile(path.join(wtMetaDir, 'locked'), '')

        const pruned = await manager.prune({ force: true })

        expect(pruned.length).toBe(1)
        await expect(fs.access(wtMetaDir)).rejects.toThrow()
      })
    })

    describe('Dry run mode', () => {
      it('should not prune in dry run mode', async () => {
        // Create stale worktree metadata
        const wtMetaDir = path.join(gitDir, 'worktrees', 'dry-prune-wt')
        await fs.mkdir(wtMetaDir, { recursive: true })
        await fs.writeFile(path.join(wtMetaDir, 'HEAD'), sampleSha + '\n')
        await fs.writeFile(path.join(wtMetaDir, 'gitdir'), '/nonexistent/dry-path/.git\n')

        const pruned = await manager.prune({ dryRun: true })

        expect(pruned.length).toBe(1)

        // Metadata should still exist
        const stat = await fs.stat(wtMetaDir)
        expect(stat.isDirectory()).toBe(true)

        // Cleanup
        await fs.rm(wtMetaDir, { recursive: true, force: true })
      })
    })
  })

  // ==========================================================================
  // lock/unlock Tests
  // ==========================================================================

  describe('lock', () => {
    it('should lock a worktree', async () => {
      await createBranch(gitDir, 'lock-test')
      const wtPath = path.join(repoPath, '..', 'lock-test-wt')
      await manager.add(wtPath, { branch: 'lock-test' })

      await manager.lock(wtPath, { reason: 'On USB drive' })

      const worktrees = await manager.list()
      const wt = worktrees.find(w => w.path === wtPath)
      expect(wt?.isLocked).toBe(true)
      expect(wt?.lockReason).toBe('On USB drive')

      await manager.remove(wtPath, { force: true })
    })

    it('should fail if worktree not found', async () => {
      await expect(
        manager.lock('/nonexistent/path')
      ).rejects.toThrow(WorktreeError)

      await expect(
        manager.lock('/nonexistent/path')
      ).rejects.toMatchObject({
        code: 'NOT_FOUND'
      })
    })

    it('should fail if trying to lock main worktree', async () => {
      await expect(
        manager.lock(repoPath)
      ).rejects.toThrow(WorktreeError)

      await expect(
        manager.lock(repoPath)
      ).rejects.toMatchObject({
        code: 'MAIN_WORKTREE'
      })
    })

    it('should fail if worktree is already locked', async () => {
      await createBranch(gitDir, 'already-locked')
      const wtPath = path.join(repoPath, '..', 'already-locked-wt')
      await manager.add(wtPath, { branch: 'already-locked', lock: true })

      await expect(
        manager.lock(wtPath)
      ).rejects.toThrow(WorktreeError)

      await expect(
        manager.lock(wtPath)
      ).rejects.toMatchObject({
        code: 'ALREADY_LOCKED'
      })

      await manager.remove(wtPath, { force: true })
    })
  })

  describe('unlock', () => {
    it('should unlock a worktree', async () => {
      await createBranch(gitDir, 'unlock-test')
      const wtPath = path.join(repoPath, '..', 'unlock-test-wt')
      await manager.add(wtPath, { branch: 'unlock-test', lock: true })

      await manager.unlock(wtPath)

      const worktrees = await manager.list()
      const wt = worktrees.find(w => w.path === wtPath)
      expect(wt?.isLocked).toBe(false)

      await manager.remove(wtPath)
    })

    it('should fail if worktree not found', async () => {
      await expect(
        manager.unlock('/nonexistent/path')
      ).rejects.toThrow(WorktreeError)

      await expect(
        manager.unlock('/nonexistent/path')
      ).rejects.toMatchObject({
        code: 'NOT_FOUND'
      })
    })

    it('should fail if worktree is not locked', async () => {
      await createBranch(gitDir, 'not-locked')
      const wtPath = path.join(repoPath, '..', 'not-locked-wt')
      await manager.add(wtPath, { branch: 'not-locked' })

      await expect(
        manager.unlock(wtPath)
      ).rejects.toThrow(WorktreeError)

      await expect(
        manager.unlock(wtPath)
      ).rejects.toMatchObject({
        code: 'NOT_LOCKED'
      })

      await manager.remove(wtPath)
    })
  })

  // ==========================================================================
  // move Tests
  // ==========================================================================

  describe('move', () => {
    describe('Basic move', () => {
      it('should move a worktree to new path', async () => {
        await createBranch(gitDir, 'move-test')
        const wtPath = path.join(repoPath, '..', 'move-test-wt')
        const newPath = path.join(repoPath, '..', 'moved-wt')
        await manager.add(wtPath, { branch: 'move-test' })

        const worktree = await manager.move(wtPath, newPath)

        expect(worktree.path).toBe(newPath)

        // Old path should not exist
        await expect(fs.access(wtPath)).rejects.toThrow()

        // New path should exist
        const stat = await fs.stat(newPath)
        expect(stat.isDirectory()).toBe(true)

        await manager.remove(newPath)
      })

      it('should update metadata after move', async () => {
        await createBranch(gitDir, 'move-meta')
        const wtPath = path.join(repoPath, '..', 'move-meta-wt')
        const newPath = path.join(repoPath, '..', 'moved-meta-wt')
        await manager.add(wtPath, { branch: 'move-meta' })

        await manager.move(wtPath, newPath)

        // Check updated .git file
        const gitFileContent = await fs.readFile(path.join(newPath, '.git'), 'utf8')
        expect(gitFileContent).toContain('moved-meta-wt')

        await manager.remove(newPath)
      })
    })

    describe('Cannot move main worktree', () => {
      it('should fail if trying to move main worktree', async () => {
        await expect(
          manager.move(repoPath, '/some/new/path')
        ).rejects.toThrow(WorktreeError)

        await expect(
          manager.move(repoPath, '/some/new/path')
        ).rejects.toMatchObject({
          code: 'MAIN_WORKTREE'
        })
      })
    })

    describe('Worktree not found', () => {
      it('should fail if worktree does not exist', async () => {
        await expect(
          manager.move('/nonexistent/path', '/new/path')
        ).rejects.toThrow(WorktreeError)

        await expect(
          manager.move('/nonexistent/path', '/new/path')
        ).rejects.toMatchObject({
          code: 'NOT_FOUND'
        })
      })
    })

    describe('Locked worktrees', () => {
      it('should fail if worktree is locked', async () => {
        await createBranch(gitDir, 'locked-move')
        const wtPath = path.join(repoPath, '..', 'locked-move-wt')
        const newPath = path.join(repoPath, '..', 'locked-moved-wt')
        await manager.add(wtPath, { branch: 'locked-move', lock: true })

        await expect(
          manager.move(wtPath, newPath)
        ).rejects.toThrow(WorktreeError)

        await expect(
          manager.move(wtPath, newPath)
        ).rejects.toMatchObject({
          code: 'LOCKED'
        })

        await manager.remove(wtPath, { force: true })
      })

      it('should move locked worktree with force option', async () => {
        await createBranch(gitDir, 'force-move')
        const wtPath = path.join(repoPath, '..', 'force-move-wt')
        const newPath = path.join(repoPath, '..', 'force-moved-wt')
        await manager.add(wtPath, { branch: 'force-move', lock: true })

        const worktree = await manager.move(wtPath, newPath, { force: true })

        expect(worktree.path).toBe(newPath)

        await manager.remove(newPath, { force: true })
      })
    })

    describe('Destination exists', () => {
      it('should fail if destination already exists', async () => {
        await createBranch(gitDir, 'dest-exists')
        const wtPath = path.join(repoPath, '..', 'dest-exists-wt')
        const newPath = path.join(repoPath, '..', 'existing-dest')
        await manager.add(wtPath, { branch: 'dest-exists' })
        await fs.mkdir(newPath, { recursive: true })

        await expect(
          manager.move(wtPath, newPath)
        ).rejects.toThrow(WorktreeError)

        await expect(
          manager.move(wtPath, newPath)
        ).rejects.toMatchObject({
          code: 'PATH_EXISTS'
        })

        await fs.rm(newPath, { recursive: true, force: true })
        await manager.remove(wtPath)
      })
    })

    describe('Dry run mode', () => {
      it('should not move worktree in dry run mode', async () => {
        await createBranch(gitDir, 'dry-move')
        const wtPath = path.join(repoPath, '..', 'dry-move-wt')
        const newPath = path.join(repoPath, '..', 'dry-moved-wt')
        await manager.add(wtPath, { branch: 'dry-move' })

        const worktree = await manager.move(wtPath, newPath, { dryRun: true })

        expect(worktree.path).toBe(newPath)

        // Original should still exist
        const stat = await fs.stat(wtPath)
        expect(stat.isDirectory()).toBe(true)

        // New path should not exist
        await expect(fs.access(newPath)).rejects.toThrow()

        await manager.remove(wtPath)
      })
    })
  })

  // ==========================================================================
  // get Tests
  // ==========================================================================

  describe('get', () => {
    it('should get information about a specific worktree', async () => {
      await createBranch(gitDir, 'get-test')
      const wtPath = path.join(repoPath, '..', 'get-test-wt')
      await manager.add(wtPath, { branch: 'get-test' })

      const worktree = await manager.get(wtPath)

      expect(worktree).toBeDefined()
      expect(worktree?.path).toBe(wtPath)
      expect(worktree?.branch).toBe('refs/heads/get-test')

      await manager.remove(wtPath)
    })

    it('should return null if worktree does not exist', async () => {
      const worktree = await manager.get('/nonexistent/path')

      expect(worktree).toBeNull()
    })

    it('should get main worktree', async () => {
      const worktree = await manager.get(repoPath)

      expect(worktree).toBeDefined()
      expect(worktree?.isMain).toBe(true)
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

  it('addWorktree should create worktree', async () => {
    await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'feature'), sampleSha + '\n')
    const wtPath = path.join(repoPath, '..', 'conv-add-wt')

    const worktree = await addWorktree(gitDir, wtPath, { branch: 'feature' })

    expect(worktree).toBeDefined()
    expect(worktree.path).toBe(wtPath)

    await fs.rm(wtPath, { recursive: true, force: true })
  })

  it('listWorktrees should list worktrees', async () => {
    const worktrees = await listWorktrees(gitDir)

    expect(worktrees).toBeDefined()
    expect(Array.isArray(worktrees)).toBe(true)
    expect(worktrees.length).toBeGreaterThanOrEqual(1)
  })

  it('removeWorktree should remove worktree', async () => {
    await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'remove-conv'), sampleSha + '\n')
    const wtPath = path.join(repoPath, '..', 'conv-remove-wt')
    await addWorktree(gitDir, wtPath, { branch: 'remove-conv' })

    await removeWorktree(gitDir, wtPath)

    await expect(fs.access(wtPath)).rejects.toThrow()
  })

  it('pruneWorktrees should prune stale worktrees', async () => {
    // Create stale metadata
    const wtMetaDir = path.join(gitDir, 'worktrees', 'conv-prune-wt')
    await fs.mkdir(wtMetaDir, { recursive: true })
    await fs.writeFile(path.join(wtMetaDir, 'HEAD'), sampleSha + '\n')
    await fs.writeFile(path.join(wtMetaDir, 'gitdir'), '/nonexistent/conv-prune/.git\n')

    const pruned = await pruneWorktrees(gitDir)

    expect(pruned.length).toBe(1)
  })

  it('lockWorktree should lock worktree', async () => {
    await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'lock-conv'), sampleSha + '\n')
    const wtPath = path.join(repoPath, '..', 'conv-lock-wt')
    await addWorktree(gitDir, wtPath, { branch: 'lock-conv' })

    await lockWorktree(gitDir, wtPath, { reason: 'Test' })

    const worktrees = await listWorktrees(gitDir)
    const wt = worktrees.find(w => w.path === wtPath)
    expect(wt?.isLocked).toBe(true)

    await removeWorktree(gitDir, wtPath, { force: true })
  })

  it('unlockWorktree should unlock worktree', async () => {
    await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'unlock-conv'), sampleSha + '\n')
    const wtPath = path.join(repoPath, '..', 'conv-unlock-wt')
    await addWorktree(gitDir, wtPath, { branch: 'unlock-conv', lock: true })

    await unlockWorktree(gitDir, wtPath)

    const worktrees = await listWorktrees(gitDir)
    const wt = worktrees.find(w => w.path === wtPath)
    expect(wt?.isLocked).toBe(false)

    await removeWorktree(gitDir, wtPath)
  })

  it('moveWorktree should move worktree', async () => {
    await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'move-conv'), sampleSha + '\n')
    const wtPath = path.join(repoPath, '..', 'conv-move-wt')
    const newPath = path.join(repoPath, '..', 'conv-moved-wt')
    await addWorktree(gitDir, wtPath, { branch: 'move-conv' })

    const worktree = await moveWorktree(gitDir, wtPath, newPath)

    expect(worktree.path).toBe(newPath)

    await removeWorktree(gitDir, newPath)
  })
})
