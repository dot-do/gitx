/**
 * Interactive Staging Tests
 *
 * Tests for the interactive staging module (git add -p / git reset -p).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  InteractiveStager,
  splitHunk,
  editHunk,
  formatHunkForDisplay,
  getHelpText,
  createPartialPatch,
  isBinaryContent,
  stageHunksInteractively,
  type InteractiveHunk,
  type InteractiveOptions,
  type InteractiveResult,
  type FileChange
} from '../../src/core/interactive'
import { parsePatch, formatPatch, createPatch } from '../../src/core/patch'
import type { PatchHunk, PatchLine } from '../../src/core/patch'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-interactive-test-'))
}

/**
 * Clean up temporary directory
 */
async function removeTempDir(dirPath: string): Promise<void> {
  try {
    await fs.rm(dirPath, { recursive: true, force: true })
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Create a sample diff for testing
 */
function createSampleDiff(): string {
  return `diff --git a/file.txt b/file.txt
--- a/file.txt
+++ b/file.txt
@@ -1,5 +1,5 @@
 line 1
-line 2
+modified line 2
 line 3
 line 4
 line 5
@@ -10,5 +10,6 @@
 line 10
 line 11
-line 12
+modified line 12
+added line 13
 line 14
 line 15`
}

/**
 * Create a multi-file diff for testing
 */
function createMultiFileDiff(): string {
  return `diff --git a/src/index.ts b/src/index.ts
index abc1234..def5678 100644
--- a/src/index.ts
+++ b/src/index.ts
@@ -1,3 +1,4 @@
 export {}
+console.log('hello')
 // more code
 // end
diff --git a/README.md b/README.md
index 1234567..89abcde 100644
--- a/README.md
+++ b/README.md
@@ -1,2 +1,3 @@
 # Title
+Description here
 ## Subtitle`
}

/**
 * Create a splittable hunk for testing
 */
function createSplittableHunk(): PatchHunk {
  return {
    oldStart: 1,
    oldCount: 10,
    newStart: 1,
    newCount: 11,
    lines: [
      { type: 'context', content: 'line 1' },
      { type: 'deletion', content: 'old line 2' },
      { type: 'addition', content: 'new line 2' },
      { type: 'context', content: 'line 3' },
      { type: 'context', content: 'line 4' },
      { type: 'context', content: 'line 5' },
      { type: 'deletion', content: 'old line 6' },
      { type: 'addition', content: 'new line 6' },
      { type: 'addition', content: 'added line 7' },
      { type: 'context', content: 'line 8' },
      { type: 'context', content: 'line 9' },
      { type: 'context', content: 'line 10' }
    ]
  }
}

// ============================================================================
// Test Suite
// ============================================================================

describe('Interactive Staging Module', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // InteractiveStager Tests
  // ==========================================================================
  describe('InteractiveStager', () => {
    it('should parse diff output into files and hunks', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())
      const files = stager.getFiles()

      expect(files.length).toBe(1)
      expect(files[0].path).toBe('file.txt')
      expect(files[0].hunks.length).toBe(2)
    })

    it('should parse multi-file diffs', () => {
      const stager = new InteractiveStager(tempDir, createMultiFileDiff())
      const files = stager.getFiles()

      expect(files.length).toBe(2)
      expect(files[0].path).toBe('src/index.ts')
      expect(files[1].path).toBe('README.md')
    })

    it('should get hunks for a specific file', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())
      const hunks = stager.getHunksForFile('file.txt')

      expect(hunks.length).toBe(2)
      expect(hunks[0].filePath).toBe('file.txt')
      expect(hunks[0].index).toBe(0)
    })

    it('should return empty array for non-existent file', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())
      const hunks = stager.getHunksForFile('nonexistent.txt')

      expect(hunks).toHaveLength(0)
    })

    it('should track current hunk position', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      const firstHunk = stager.getCurrentHunk()
      expect(firstHunk).not.toBeNull()
      expect(firstHunk?.index).toBe(0)

      stager.nextHunk()
      const secondHunk = stager.getCurrentHunk()
      expect(secondHunk?.index).toBe(1)
    })

    it('should navigate between hunks', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      expect(stager.nextHunk()).toBe(true)
      expect(stager.previousHunk()).toBe(true)
      expect(stager.previousHunk()).toBe(false) // At start
    })

    it('should navigate between files', () => {
      const stager = new InteractiveStager(tempDir, createMultiFileDiff())

      const firstFile = stager.getCurrentFile()
      expect(firstFile?.path).toBe('src/index.ts')

      stager.nextHunk()
      const secondFile = stager.getCurrentFile()
      expect(secondFile?.path).toBe('README.md')
    })

    it('should go to specific hunk', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      expect(stager.goToHunk(0, 1)).toBe(true)
      expect(stager.getCurrentHunk()?.index).toBe(1)

      expect(stager.goToHunk(5, 0)).toBe(false) // Invalid file
      expect(stager.goToHunk(0, 10)).toBe(false) // Invalid hunk
    })

    it('should set hunk status', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      stager.setCurrentHunkStatus('stage')
      const hunk = stager.getCurrentHunk()
      expect(hunk?.status).toBe('stage')
    })

    it('should stage remaining hunks in file', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      stager.stageRemainingInFile()

      const hunks = stager.getHunksForFile('file.txt')
      expect(hunks[0].status).toBe('stage')
      expect(hunks[1].status).toBe('stage')
    })

    it('should skip remaining hunks in file', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      stager.skipRemainingInFile()

      const hunks = stager.getHunksForFile('file.txt')
      expect(hunks[0].status).toBe('skip')
      expect(hunks[1].status).toBe('skip')
    })

    it('should find next undecided hunk', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      stager.setCurrentHunkStatus('stage')
      expect(stager.findNextUndecided()).toBe(true)
      expect(stager.getCurrentHunk()?.status).toBe('undecided')
    })

    it('should find previous undecided hunk', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      stager.goToHunk(0, 1)
      stager.setCurrentHunkStatus('stage')

      expect(stager.findPreviousUndecided()).toBe(true)
      expect(stager.getCurrentHunk()?.index).toBe(0)
    })

    it('should check for undecided hunks', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      expect(stager.hasUndecidedHunks()).toBe(true)

      stager.setCurrentHunkStatus('stage')
      stager.nextHunk()
      stager.setCurrentHunkStatus('stage')

      expect(stager.hasUndecidedHunks()).toBe(false)
    })

    it('should get staged hunks', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      stager.setCurrentHunkStatus('stage')
      stager.nextHunk()
      stager.setCurrentHunkStatus('skip')

      const staged = stager.getStagedHunks()
      expect(staged.length).toBe(1)
      expect(staged[0].index).toBe(0)
    })

    it('should get skipped hunks', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      stager.setCurrentHunkStatus('stage')
      stager.nextHunk()
      stager.setCurrentHunkStatus('skip')

      const skipped = stager.getSkippedHunks()
      expect(skipped.length).toBe(1)
      expect(skipped[0].index).toBe(1)
    })

    it('should format current hunk for display', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())
      const formatted = stager.formatCurrentHunk()

      expect(formatted).toContain('@@')
      expect(formatted).toContain('file.txt')
    })

    it('should get progress string', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())
      const progress = stager.getProgressString()

      expect(progress).toBe('(1/2)')

      stager.nextHunk()
      expect(stager.getProgressString()).toBe('(2/2)')
    })

    it('should generate staged patch', () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      stager.setCurrentHunkStatus('stage')
      stager.nextHunk()
      stager.setCurrentHunkStatus('skip')

      const patch = stager.generateStagedPatch()

      expect(patch).toContain('@@')
      expect(patch).toContain('modified line 2')
      expect(patch).not.toContain('modified line 12')
    })

    it('should identify splittable hunks', () => {
      const diff = `diff --git a/file.txt b/file.txt
--- a/file.txt
+++ b/file.txt
@@ -1,10 +1,11 @@
 line 1
-old line 2
+new line 2
 line 3
 line 4
 line 5
-old line 6
+new line 6
+added line 7
 line 8
 line 9
 line 10`

      const stager = new InteractiveStager(tempDir, diff)
      const hunk = stager.getCurrentHunk()

      expect(hunk?.splittable).toBe(true)
    })

    it('should identify non-splittable hunks', () => {
      const diff = `diff --git a/file.txt b/file.txt
--- a/file.txt
+++ b/file.txt
@@ -1,3 +1,3 @@
 line 1
-old line 2
+new line 2
 line 3`

      const stager = new InteractiveStager(tempDir, diff)
      const hunk = stager.getCurrentHunk()

      expect(hunk?.splittable).toBe(false)
    })

    it('should split current hunk', () => {
      const diff = `diff --git a/file.txt b/file.txt
--- a/file.txt
+++ b/file.txt
@@ -1,10 +1,11 @@
 line 1
-old line 2
+new line 2
 line 3
 line 4
 line 5
-old line 6
+new line 6
+added line 7
 line 8
 line 9
 line 10`

      const stager = new InteractiveStager(tempDir, diff)
      const splitResult = stager.splitCurrentHunk()

      expect(splitResult).not.toBeNull()
      expect(splitResult!.length).toBeGreaterThan(1)
    })

    it('should handle empty diff', () => {
      const stager = new InteractiveStager(tempDir, '')
      const files = stager.getFiles()

      expect(files).toHaveLength(0)
      expect(stager.getCurrentHunk()).toBeNull()
    })
  })

  // ==========================================================================
  // splitHunk Tests
  // ==========================================================================
  describe('splitHunk', () => {
    it('should split a hunk with multiple change groups', () => {
      const hunk = createSplittableHunk()
      const result = splitHunk(hunk)

      expect(result.length).toBeGreaterThan(1)
    })

    it('should not split a hunk with single change group', () => {
      const hunk: PatchHunk = {
        oldStart: 1,
        oldCount: 3,
        newStart: 1,
        newCount: 3,
        lines: [
          { type: 'context', content: 'line 1' },
          { type: 'deletion', content: 'old line 2' },
          { type: 'addition', content: 'new line 2' },
          { type: 'context', content: 'line 3' }
        ]
      }

      const result = splitHunk(hunk)
      expect(result.length).toBe(1)
    })

    it('should preserve line numbers in split hunks', () => {
      const hunk = createSplittableHunk()
      const result = splitHunk(hunk)

      // First split hunk should start at the original start
      expect(result[0].oldStart).toBe(1)
    })

    it('should include context lines in each split hunk', () => {
      const hunk = createSplittableHunk()
      const result = splitHunk(hunk)

      for (const splitHunk of result) {
        const hasContext = splitHunk.lines.some(l => l.type === 'context')
        expect(hasContext).toBe(true)
      }
    })

    it('should handle hunk with changes at edges', () => {
      const hunk: PatchHunk = {
        oldStart: 1,
        oldCount: 6,
        newStart: 1,
        newCount: 7,
        lines: [
          { type: 'deletion', content: 'old first' },
          { type: 'addition', content: 'new first' },
          { type: 'context', content: 'middle 1' },
          { type: 'context', content: 'middle 2' },
          { type: 'context', content: 'middle 3' },
          { type: 'deletion', content: 'old last' },
          { type: 'addition', content: 'new last' },
          { type: 'addition', content: 'extra last' }
        ]
      }

      const result = splitHunk(hunk)
      expect(result.length).toBeGreaterThan(1)
    })
  })

  // ==========================================================================
  // editHunk Tests
  // ==========================================================================
  describe('editHunk', () => {
    it('should parse edited hunk text', () => {
      const original: PatchHunk = {
        oldStart: 1,
        oldCount: 3,
        newStart: 1,
        newCount: 3,
        lines: [
          { type: 'context', content: 'line 1' },
          { type: 'deletion', content: 'old line 2' },
          { type: 'addition', content: 'new line 2' },
          { type: 'context', content: 'line 3' }
        ]
      }

      const editedText = ` line 1
-old line 2
+different line 2
 line 3`

      const result = editHunk(original, editedText)

      expect(result).not.toBeNull()
      expect(result!.lines[2].content).toBe('different line 2')
    })

    it('should return null for invalid edit', () => {
      const original: PatchHunk = {
        oldStart: 1,
        oldCount: 3,
        newStart: 1,
        newCount: 3,
        lines: [
          { type: 'context', content: 'line 1' },
          { type: 'deletion', content: 'old' },
          { type: 'addition', content: 'new' },
          { type: 'context', content: 'line 3' }
        ]
      }

      // Invalid - line without proper prefix
      const editedText = `invalid line
 line 1`

      const result = editHunk(original, editedText)
      expect(result).toBeNull()
    })

    it('should return null for empty edit', () => {
      const original: PatchHunk = {
        oldStart: 1,
        oldCount: 1,
        newStart: 1,
        newCount: 1,
        lines: [{ type: 'context', content: 'line' }]
      }

      const result = editHunk(original, '')
      expect(result).toBeNull()
    })

    it('should calculate correct counts after edit', () => {
      const original: PatchHunk = {
        oldStart: 1,
        oldCount: 2,
        newStart: 1,
        newCount: 2,
        lines: [
          { type: 'deletion', content: 'old' },
          { type: 'addition', content: 'new' }
        ]
      }

      const editedText = `-old
+new
+extra`

      const result = editHunk(original, editedText)

      expect(result).not.toBeNull()
      expect(result!.oldCount).toBe(1)
      expect(result!.newCount).toBe(2)
    })

    it('should handle no newline marker', () => {
      const original: PatchHunk = {
        oldStart: 1,
        oldCount: 1,
        newStart: 1,
        newCount: 1,
        lines: [{ type: 'context', content: 'line' }]
      }

      const editedText = ` line
\\ No newline at end of file`

      const result = editHunk(original, editedText)

      expect(result).not.toBeNull()
      expect(result!.lines[0].noNewline).toBe(true)
    })
  })

  // ==========================================================================
  // formatHunkForDisplay Tests
  // ==========================================================================
  describe('formatHunkForDisplay', () => {
    it('should format hunk with proper prefixes', () => {
      const hunk: PatchHunk = {
        oldStart: 1,
        oldCount: 3,
        newStart: 1,
        newCount: 3,
        lines: [
          { type: 'context', content: 'line 1' },
          { type: 'deletion', content: 'old line 2' },
          { type: 'addition', content: 'new line 2' },
          { type: 'context', content: 'line 3' }
        ]
      }

      const formatted = formatHunkForDisplay(hunk)

      expect(formatted).toContain('@@ -1,3 +1,3 @@')
      expect(formatted).toContain(' line 1')
      expect(formatted).toContain('-old line 2')
      expect(formatted).toContain('+new line 2')
    })

    it('should include hunk header if present', () => {
      const hunk: PatchHunk = {
        oldStart: 10,
        oldCount: 3,
        newStart: 10,
        newCount: 3,
        header: 'function test()',
        lines: [
          { type: 'context', content: '  code' },
          { type: 'deletion', content: '  old' },
          { type: 'addition', content: '  new' }
        ]
      }

      const formatted = formatHunkForDisplay(hunk)
      expect(formatted).toContain('function test()')
    })

    it('should handle no newline marker', () => {
      const hunk: PatchHunk = {
        oldStart: 1,
        oldCount: 1,
        newStart: 1,
        newCount: 1,
        lines: [
          { type: 'context', content: 'last line', noNewline: true }
        ]
      }

      const formatted = formatHunkForDisplay(hunk)
      expect(formatted).toContain('\\ No newline at end of file')
    })
  })

  // ==========================================================================
  // getHelpText Tests
  // ==========================================================================
  describe('getHelpText', () => {
    it('should return help text with all commands', () => {
      const help = getHelpText()

      expect(help).toContain('y -')
      expect(help).toContain('n -')
      expect(help).toContain('q -')
      expect(help).toContain('a -')
      expect(help).toContain('d -')
      expect(help).toContain('s -')
      expect(help).toContain('e -')
      expect(help).toContain('? -')
    })
  })

  // ==========================================================================
  // createPartialPatch Tests
  // ==========================================================================
  describe('createPartialPatch', () => {
    it('should create patch with only selected hunks', () => {
      const fullPatch = createSampleDiff()
      const selections = new Map<string, number[]>([
        ['file.txt', [0]]
      ])

      const partial = createPartialPatch(fullPatch, selections)

      expect(partial).toContain('modified line 2')
      expect(partial).not.toContain('modified line 12')
    })

    it('should handle multiple files', () => {
      const fullPatch = createMultiFileDiff()
      const selections = new Map<string, number[]>([
        ['src/index.ts', [0]],
        ['README.md', [0]]
      ])

      const partial = createPartialPatch(fullPatch, selections)

      expect(partial).toContain('src/index.ts')
      expect(partial).toContain('README.md')
    })

    it('should skip files with no selected hunks', () => {
      const fullPatch = createMultiFileDiff()
      const selections = new Map<string, number[]>([
        ['src/index.ts', [0]]
      ])

      const partial = createPartialPatch(fullPatch, selections)

      expect(partial).toContain('src/index.ts')
      expect(partial).not.toContain('README.md')
    })

    it('should handle empty selections', () => {
      const fullPatch = createSampleDiff()
      const selections = new Map<string, number[]>()

      const partial = createPartialPatch(fullPatch, selections)
      expect(partial).toBe('')
    })
  })

  // ==========================================================================
  // isBinaryContent Tests
  // ==========================================================================
  describe('isBinaryContent', () => {
    it('should detect binary content with null bytes', () => {
      const binary = Buffer.from([0x00, 0xff, 0x00, 0xff])
      expect(isBinaryContent(binary)).toBe(true)
    })

    it('should detect text content', () => {
      const text = Buffer.from('Hello, World!')
      expect(isBinaryContent(text)).toBe(false)
    })

    it('should handle string input', () => {
      expect(isBinaryContent('Hello, World!')).toBe(false)
      expect(isBinaryContent('Hello\x00World')).toBe(true)
    })

    it('should handle empty content', () => {
      expect(isBinaryContent(Buffer.from([]))).toBe(false)
      expect(isBinaryContent('')).toBe(false)
    })

    it('should check only first 8000 bytes', () => {
      // Large text file should be detected as text
      const largeText = Buffer.from('x'.repeat(10000))
      expect(isBinaryContent(largeText)).toBe(false)
    })
  })

  // ==========================================================================
  // Interactive Session Tests (Mocked)
  // ==========================================================================
  describe('Interactive Session', () => {
    it('should handle y action to stage hunk', async () => {
      const diff = createSampleDiff()
      const responses = ['y', 'y']
      let responseIndex = 0

      const result = await stageHunksInteractively(tempDir, diff, {
        mode: 'add',
        prompt: async () => responses[responseIndex++],
        output: () => {}
      })

      expect(result.staged.length).toBe(2)
      expect(result.completed).toBe(true)
    })

    it('should handle n action to skip hunk', async () => {
      const diff = createSampleDiff()
      const responses = ['n', 'n']
      let responseIndex = 0

      const result = await stageHunksInteractively(tempDir, diff, {
        mode: 'add',
        prompt: async () => responses[responseIndex++],
        output: () => {}
      })

      expect(result.staged.length).toBe(0)
      expect(result.skipped.length).toBe(2)
    })

    it('should handle q action to quit', async () => {
      const diff = createSampleDiff()

      const result = await stageHunksInteractively(tempDir, diff, {
        mode: 'add',
        prompt: async () => 'q',
        output: () => {}
      })

      expect(result.completed).toBe(false)
    })

    it('should handle a action to stage remaining in file', async () => {
      const diff = createSampleDiff()

      const result = await stageHunksInteractively(tempDir, diff, {
        mode: 'add',
        prompt: async () => 'a',
        output: () => {}
      })

      expect(result.staged.length).toBe(2)
    })

    it('should handle d action to skip remaining in file', async () => {
      const diff = createSampleDiff()

      const result = await stageHunksInteractively(tempDir, diff, {
        mode: 'add',
        prompt: async () => 'd',
        output: () => {}
      })

      expect(result.skipped.length).toBe(2)
    })

    it('should require prompt and output callbacks', async () => {
      const stager = new InteractiveStager(tempDir, createSampleDiff())

      await expect(stager.run({
        mode: 'add'
      })).rejects.toThrow('Interactive staging requires prompt and output callbacks')
    })
  })

  // ==========================================================================
  // Binary File Handling Tests
  // ==========================================================================
  describe('Binary File Handling', () => {
    it('should identify binary file in diff', () => {
      const binaryDiff = `diff --git a/image.png b/image.png
Binary files a/image.png and b/image.png differ`

      const stager = new InteractiveStager(tempDir, binaryDiff)
      const files = stager.getFiles()

      expect(files.length).toBe(1)
      expect(files[0].isBinary).toBe(true)
    })
  })

  // ==========================================================================
  // Edge Cases
  // ==========================================================================
  describe('Edge Cases', () => {
    it('should handle file with single line change', () => {
      const diff = `diff --git a/single.txt b/single.txt
--- a/single.txt
+++ b/single.txt
@@ -1 +1 @@
-old
+new`

      const stager = new InteractiveStager(tempDir, diff)
      const files = stager.getFiles()

      expect(files.length).toBe(1)
      expect(files[0].hunks.length).toBe(1)
    })

    it('should handle new file diff', () => {
      const diff = `diff --git a/new.txt b/new.txt
new file mode 100644
--- /dev/null
+++ b/new.txt
@@ -0,0 +1,3 @@
+line 1
+line 2
+line 3`

      const stager = new InteractiveStager(tempDir, diff)
      const files = stager.getFiles()

      expect(files.length).toBe(1)
      expect(files[0].isNewFile).toBe(true)
    })

    it('should handle deleted file diff', () => {
      const diff = `diff --git a/deleted.txt b/deleted.txt
deleted file mode 100644
--- a/deleted.txt
+++ /dev/null
@@ -1,3 +0,0 @@
-line 1
-line 2
-line 3`

      const stager = new InteractiveStager(tempDir, diff)
      const files = stager.getFiles()

      expect(files.length).toBe(1)
      expect(files[0].isDeleted).toBe(true)
    })

    it('should handle file with no changes', () => {
      const stager = new InteractiveStager(tempDir, '')
      expect(stager.getFiles()).toHaveLength(0)
    })

    it('should handle unicode content', () => {
      const diff = `diff --git a/unicode.txt b/unicode.txt
--- a/unicode.txt
+++ b/unicode.txt
@@ -1,2 +1,2 @@
 Hello
-World
+World (modified)`

      const stager = new InteractiveStager(tempDir, diff)
      const hunk = stager.getCurrentHunk()

      expect(hunk).not.toBeNull()
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Interactive Module Exports', () => {
  it('should export InteractiveStager class', async () => {
    const module = await import('../../src/core/interactive')
    expect(module.InteractiveStager).toBeDefined()
  })

  it('should export splitHunk function', async () => {
    const module = await import('../../src/core/interactive')
    expect(typeof module.splitHunk).toBe('function')
  })

  it('should export editHunk function', async () => {
    const module = await import('../../src/core/interactive')
    expect(typeof module.editHunk).toBe('function')
  })

  it('should export formatHunkForDisplay function', async () => {
    const module = await import('../../src/core/interactive')
    expect(typeof module.formatHunkForDisplay).toBe('function')
  })

  it('should export getHelpText function', async () => {
    const module = await import('../../src/core/interactive')
    expect(typeof module.getHelpText).toBe('function')
  })

  it('should export stageHunksInteractively function', async () => {
    const module = await import('../../src/core/interactive')
    expect(typeof module.stageHunksInteractively).toBe('function')
  })

  it('should export createPartialPatch function', async () => {
    const module = await import('../../src/core/interactive')
    expect(typeof module.createPartialPatch).toBe('function')
  })

  it('should export isBinaryContent function', async () => {
    const module = await import('../../src/core/interactive')
    expect(typeof module.isBinaryContent).toBe('function')
  })
})
