import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import { sparseCheckoutCommand } from '../../../src/cli/commands/sparse-checkout'
import type { CommandContext } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary git repository for testing
 */
async function createTestRepo(): Promise<{ repoPath: string; gitDir: string; cleanup: () => Promise<void> }> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-sparse-cli-test-'))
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

/**
 * Create a test command context
 */
function createContext(
  cwd: string,
  args: string[] = [],
  options: Record<string, unknown> = {}
): { ctx: CommandContext; stdout: string[]; stderr: string[] } {
  const stdout: string[] = []
  const stderr: string[] = []

  const ctx: CommandContext = {
    cwd,
    args,
    options,
    rawArgs: [],
    stdout: (msg) => stdout.push(msg),
    stderr: (msg) => stderr.push(msg)
  }

  return { ctx, stdout, stderr }
}

// ============================================================================
// Tests
// ============================================================================

describe('sparse-checkout command', () => {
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

  // ==========================================================================
  // Help
  // ==========================================================================

  describe('help', () => {
    it('should show help with --help flag', async () => {
      const { ctx, stdout } = createContext(repoPath, [], { help: true })

      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('sparse-checkout')
      expect(stdout.join('\n')).toContain('Usage')
    })
  })

  // ==========================================================================
  // status subcommand
  // ==========================================================================

  describe('status', () => {
    it('should show disabled status when not enabled', async () => {
      const { ctx, stdout } = createContext(repoPath, ['status'])

      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('disabled')
    })

    it('should show enabled status after init', async () => {
      // First init
      const initCtx = createContext(repoPath, ['init'])
      await sparseCheckoutCommand(initCtx.ctx)

      // Then check status
      const { ctx, stdout } = createContext(repoPath, ['status'])
      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('enabled')
    })
  })

  // ==========================================================================
  // init subcommand
  // ==========================================================================

  describe('init', () => {
    it('should initialize sparse checkout', async () => {
      const { ctx, stdout } = createContext(repoPath, ['init'])

      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('Initialized sparse checkout')
      expect(stdout.join('\n')).toContain('cone')
    })

    it('should initialize with no-cone mode', async () => {
      const { ctx, stdout } = createContext(repoPath, ['init'], { 'no-cone': true })

      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('pattern')
    })

    it('should initialize with initial patterns', async () => {
      const { ctx, stdout } = createContext(repoPath, ['init', 'src/', 'lib/'])

      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('Initialized sparse checkout')
    })
  })

  // ==========================================================================
  // add subcommand
  // ==========================================================================

  describe('add', () => {
    it('should add directories to sparse checkout', async () => {
      // First init
      const initCtx = createContext(repoPath, ['init'])
      await sparseCheckoutCommand(initCtx.ctx)

      // Then add
      const { ctx, stdout } = createContext(repoPath, ['add', 'src/', 'lib/'])
      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('Added 2 path(s)')
    })

    it('should fail if not enabled', async () => {
      const { ctx } = createContext(repoPath, ['add', 'src/'])

      await expect(sparseCheckoutCommand(ctx)).rejects.toThrow()
    })

    it('should fail if no paths specified', async () => {
      const initCtx = createContext(repoPath, ['init'])
      await sparseCheckoutCommand(initCtx.ctx)

      const { ctx } = createContext(repoPath, ['add'])

      await expect(sparseCheckoutCommand(ctx)).rejects.toThrow('No paths specified')
    })
  })

  // ==========================================================================
  // set subcommand
  // ==========================================================================

  describe('set', () => {
    it('should set directories', async () => {
      // First init
      const initCtx = createContext(repoPath, ['init'])
      await sparseCheckoutCommand(initCtx.ctx)

      // Then set
      const { ctx, stdout } = createContext(repoPath, ['set', 'src/', 'tests/'])
      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('Set sparse checkout')
    })

    it('should fail if no paths specified', async () => {
      const initCtx = createContext(repoPath, ['init'])
      await sparseCheckoutCommand(initCtx.ctx)

      const { ctx } = createContext(repoPath, ['set'])

      await expect(sparseCheckoutCommand(ctx)).rejects.toThrow('No paths specified')
    })
  })

  // ==========================================================================
  // list subcommand
  // ==========================================================================

  describe('list', () => {
    it('should list patterns', async () => {
      // First init with patterns
      const initCtx = createContext(repoPath, ['init', 'src/'])
      await sparseCheckoutCommand(initCtx.ctx)

      // Then list
      const { ctx, stdout } = createContext(repoPath, ['list'])
      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('src/')
    })

    it('should show message when no patterns', async () => {
      const { ctx, stdout } = createContext(repoPath, ['list'])

      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('No sparse checkout patterns')
    })
  })

  // ==========================================================================
  // disable subcommand
  // ==========================================================================

  describe('disable', () => {
    it('should disable sparse checkout', async () => {
      // First init
      const initCtx = createContext(repoPath, ['init'])
      await sparseCheckoutCommand(initCtx.ctx)

      // Then disable
      const { ctx, stdout } = createContext(repoPath, ['disable'])
      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('disabled')
    })

    it('should fail if not enabled', async () => {
      const { ctx } = createContext(repoPath, ['disable'])

      await expect(sparseCheckoutCommand(ctx)).rejects.toThrow()
    })
  })

  // ==========================================================================
  // reapply subcommand
  // ==========================================================================

  describe('reapply', () => {
    it('should reapply patterns', async () => {
      // First init
      const initCtx = createContext(repoPath, ['init', 'src/'])
      await sparseCheckoutCommand(initCtx.ctx)

      // Then reapply
      const { ctx, stdout } = createContext(repoPath, ['reapply'])
      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('reapplied')
    })

    it('should fail if not enabled', async () => {
      const { ctx } = createContext(repoPath, ['reapply'])

      await expect(sparseCheckoutCommand(ctx)).rejects.toThrow()
    })
  })

  // ==========================================================================
  // Default behavior
  // ==========================================================================

  describe('default (no subcommand)', () => {
    it('should show status by default', async () => {
      const { ctx, stdout } = createContext(repoPath, [])

      await sparseCheckoutCommand(ctx)

      expect(stdout.join('\n')).toContain('Sparse checkout')
    })
  })

  // ==========================================================================
  // Error handling
  // ==========================================================================

  describe('error handling', () => {
    it('should fail for unknown subcommand', async () => {
      const { ctx } = createContext(repoPath, ['unknown'])

      await expect(sparseCheckoutCommand(ctx)).rejects.toThrow('Unknown subcommand')
    })

    it('should fail outside git repository', async () => {
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-sparse-no-git-'))

      try {
        const { ctx } = createContext(tempDir, ['status'])

        await expect(sparseCheckoutCommand(ctx)).rejects.toThrow('not a git repository')
      } finally {
        await fs.rm(tempDir, { recursive: true, force: true })
      }
    })
  })
})
