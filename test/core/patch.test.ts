import { describe, it, expect } from 'vitest'
import {
  parsePatch,
  parseUnifiedDiff,
  applyPatch,
  applyHunk,
  reversePatch,
  type Patch,
  type PatchHunk,
  type PatchOptions,
} from '../../src/core/patch'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Helper to create a simple unified diff
 */
function createSimplePatch(
  oldPath: string,
  newPath: string,
  oldContent: string,
  newContent: string
): string {
  const oldLines = oldContent.split('\n')
  const newLines = newContent.split('\n')

  let patch = `--- a/${oldPath}\n`
  patch += `+++ b/${newPath}\n`
  patch += `@@ -1,${oldLines.length} +1,${newLines.length} @@\n`

  for (const line of oldLines) {
    patch += `-${line}\n`
  }
  for (const line of newLines) {
    patch += `+${line}\n`
  }

  return patch
}

// ============================================================================
// Patch Parsing Tests
// ============================================================================

describe('Patch Parsing', () => {
  describe('parsePatch', () => {
    it('should parse a simple unified diff', () => {
      const patchText = `--- a/file.txt
+++ b/file.txt
@@ -1,3 +1,3 @@
 line1
-line2
+modified line2
 line3
`
      const patches = parsePatch(patchText)

      expect(patches).toHaveLength(1)
      expect(patches[0].oldPath).toBe('file.txt')
      expect(patches[0].newPath).toBe('file.txt')
      expect(patches[0].hunks).toHaveLength(1)
    })

    it('should parse a patch with multiple hunks', () => {
      const patchText = `--- a/file.txt
+++ b/file.txt
@@ -1,3 +1,3 @@
 line1
-line2
+modified2
 line3
@@ -10,3 +10,4 @@
 line10
 line11
+new line
 line12
`
      const patches = parsePatch(patchText)

      expect(patches).toHaveLength(1)
      expect(patches[0].hunks).toHaveLength(2)
    })

    it('should parse a patch with multiple files', () => {
      const patchText = `--- a/file1.txt
+++ b/file1.txt
@@ -1,1 +1,1 @@
-old
+new
--- a/file2.txt
+++ b/file2.txt
@@ -1,1 +1,1 @@
-foo
+bar
`
      const patches = parsePatch(patchText)

      expect(patches).toHaveLength(2)
      expect(patches[0].oldPath).toBe('file1.txt')
      expect(patches[1].oldPath).toBe('file2.txt')
    })

    it('should parse new file creation', () => {
      const patchText = `--- /dev/null
+++ b/new-file.txt
@@ -0,0 +1,3 @@
+line1
+line2
+line3
`
      const patches = parsePatch(patchText)

      expect(patches).toHaveLength(1)
      expect(patches[0].isNewFile).toBe(true)
      expect(patches[0].oldPath).toBeNull()
      expect(patches[0].newPath).toBe('new-file.txt')
    })

    it('should parse file deletion', () => {
      const patchText = `--- a/deleted-file.txt
+++ /dev/null
@@ -1,3 +0,0 @@
-line1
-line2
-line3
`
      const patches = parsePatch(patchText)

      expect(patches).toHaveLength(1)
      expect(patches[0].isDeletedFile).toBe(true)
      expect(patches[0].oldPath).toBe('deleted-file.txt')
      expect(patches[0].newPath).toBeNull()
    })

    it('should handle git extended headers', () => {
      const patchText = `diff --git a/old-name.txt b/new-name.txt
similarity index 95%
rename from old-name.txt
rename to new-name.txt
index abc1234..def5678 100644
--- a/old-name.txt
+++ b/new-name.txt
@@ -1,1 +1,1 @@
-old content
+new content
`
      const patches = parsePatch(patchText)

      expect(patches).toHaveLength(1)
      expect(patches[0].oldPath).toBe('old-name.txt')
      expect(patches[0].newPath).toBe('new-name.txt')
    })

    it('should handle mode changes', () => {
      const patchText = `diff --git a/script.sh b/script.sh
old mode 100644
new mode 100755
--- a/script.sh
+++ b/script.sh
@@ -1,1 +1,1 @@
-old
+new
`
      const patches = parsePatch(patchText)

      expect(patches).toHaveLength(1)
      expect(patches[0].oldMode).toBe('100644')
      expect(patches[0].newMode).toBe('100755')
    })

    it('should parse hunk headers with function context', () => {
      const patchText = `--- a/file.ts
+++ b/file.ts
@@ -10,3 +10,4 @@ function foo() {
 line10
-old
+new
 line12
`
      const patches = parsePatch(patchText)

      expect(patches[0].hunks[0].header).toBe('function foo() {')
    })

    it('should handle empty patch', () => {
      const patches = parsePatch('')
      expect(patches).toHaveLength(0)
    })

    it('should handle whitespace-only patch', () => {
      const patches = parsePatch('   \n\n  \n')
      expect(patches).toHaveLength(0)
    })
  })

  describe('parseUnifiedDiff', () => {
    it('should parse standard unified diff format', () => {
      const diff = `@@ -1,3 +1,3 @@
 context
-deleted
+added
 context
`
      const hunks = parseUnifiedDiff(diff)

      expect(hunks).toHaveLength(1)
      expect(hunks[0].oldStart).toBe(1)
      expect(hunks[0].oldCount).toBe(3)
      expect(hunks[0].newStart).toBe(1)
      expect(hunks[0].newCount).toBe(3)
    })

    it('should correctly categorize line types', () => {
      const diff = `@@ -1,4 +1,4 @@
 context1
-deletion
+addition
 context2
`
      const hunks = parseUnifiedDiff(diff)

      const lines = hunks[0].lines
      expect(lines[0].type).toBe('context')
      expect(lines[1].type).toBe('deletion')
      expect(lines[2].type).toBe('addition')
      expect(lines[3].type).toBe('context')
    })
  })
})

// ============================================================================
// Patch Application Tests
// ============================================================================

describe('Patch Application', () => {
  describe('applyPatch', () => {
    it('should apply a simple modification patch', () => {
      const content = 'line1\nline2\nline3'
      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: 'file.txt',
        hunks: [{
          oldStart: 1,
          oldCount: 3,
          newStart: 1,
          newCount: 3,
          lines: [
            { type: 'context', content: 'line1' },
            { type: 'deletion', content: 'line2' },
            { type: 'addition', content: 'modified' },
            { type: 'context', content: 'line3' },
          ]
        }]
      }

      const result = applyPatch(content, patch)

      expect(result.success).toBe(true)
      expect(result.content).toBe('line1\nmodified\nline3')
    })

    it('should apply an addition patch', () => {
      const content = 'line1\nline2\nline3'
      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: 'file.txt',
        hunks: [{
          oldStart: 2,
          oldCount: 2,
          newStart: 2,
          newCount: 3,
          lines: [
            { type: 'context', content: 'line2' },
            { type: 'addition', content: 'new line' },
            { type: 'context', content: 'line3' },
          ]
        }]
      }

      const result = applyPatch(content, patch)

      expect(result.success).toBe(true)
      expect(result.content).toBe('line1\nline2\nnew line\nline3')
    })

    it('should apply a deletion patch', () => {
      const content = 'line1\nline2\nline3\nline4'
      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: 'file.txt',
        hunks: [{
          oldStart: 2,
          oldCount: 3,
          newStart: 2,
          newCount: 2,
          lines: [
            { type: 'context', content: 'line2' },
            { type: 'deletion', content: 'line3' },
            { type: 'context', content: 'line4' },
          ]
        }]
      }

      const result = applyPatch(content, patch)

      expect(result.success).toBe(true)
      expect(result.content).toBe('line1\nline2\nline4')
    })

    it('should apply a patch with multiple hunks', () => {
      const content = 'line1\nline2\nline3\nline4\nline5\nline6\nline7'
      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: 'file.txt',
        hunks: [
          {
            oldStart: 1,
            oldCount: 2,
            newStart: 1,
            newCount: 2,
            lines: [
              { type: 'context', content: 'line1' },
              { type: 'deletion', content: 'line2' },
              { type: 'addition', content: 'modified2' },
            ]
          },
          {
            oldStart: 6,
            oldCount: 2,
            newStart: 6,
            newCount: 2,
            lines: [
              { type: 'context', content: 'line6' },
              { type: 'deletion', content: 'line7' },
              { type: 'addition', content: 'modified7' },
            ]
          }
        ]
      }

      const result = applyPatch(content, patch)

      expect(result.success).toBe(true)
      expect(result.content).toBe('line1\nmodified2\nline3\nline4\nline5\nline6\nmodified7')
    })

    it('should fail when context does not match', () => {
      const content = 'line1\nDIFFERENT\nline3'
      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: 'file.txt',
        hunks: [{
          oldStart: 1,
          oldCount: 3,
          newStart: 1,
          newCount: 3,
          lines: [
            { type: 'context', content: 'line1' },
            { type: 'deletion', content: 'line2' },
            { type: 'addition', content: 'modified' },
            { type: 'context', content: 'line3' },
          ]
        }]
      }

      const result = applyPatch(content, patch)

      expect(result.success).toBe(false)
      expect(result.error).toBeDefined()
    })

    it('should handle new file creation', () => {
      const patch: Patch = {
        oldPath: null,
        newPath: 'new-file.txt',
        isNewFile: true,
        hunks: [{
          oldStart: 0,
          oldCount: 0,
          newStart: 1,
          newCount: 2,
          lines: [
            { type: 'addition', content: 'new line 1' },
            { type: 'addition', content: 'new line 2' },
          ]
        }]
      }

      const result = applyPatch('', patch)

      expect(result.success).toBe(true)
      expect(result.content).toBe('new line 1\nnew line 2')
    })

    it('should handle file deletion', () => {
      const content = 'line1\nline2'
      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: null,
        isDeletedFile: true,
        hunks: [{
          oldStart: 1,
          oldCount: 2,
          newStart: 0,
          newCount: 0,
          lines: [
            { type: 'deletion', content: 'line1' },
            { type: 'deletion', content: 'line2' },
          ]
        }]
      }

      const result = applyPatch(content, patch)

      expect(result.success).toBe(true)
      expect(result.content).toBe('')
      expect(result.isDeleted).toBe(true)
    })

    it('should apply patch with fuzz factor', () => {
      const content = 'line1\nline2\nline3'
      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: 'file.txt',
        hunks: [{
          oldStart: 2,  // Slightly off
          oldCount: 2,
          newStart: 2,
          newCount: 2,
          lines: [
            { type: 'deletion', content: 'line2' },
            { type: 'addition', content: 'modified' },
            { type: 'context', content: 'line3' },
          ]
        }]
      }

      const result = applyPatch(content, patch, { fuzz: 1 })

      expect(result.success).toBe(true)
    })
  })

  describe('applyHunk', () => {
    it('should apply a single hunk', () => {
      const lines = ['line1', 'line2', 'line3']
      const hunk: PatchHunk = {
        oldStart: 1,
        oldCount: 3,
        newStart: 1,
        newCount: 3,
        lines: [
          { type: 'context', content: 'line1' },
          { type: 'deletion', content: 'line2' },
          { type: 'addition', content: 'modified' },
          { type: 'context', content: 'line3' },
        ]
      }

      const result = applyHunk(lines, hunk, 0)

      expect(result.success).toBe(true)
      expect(result.lines).toEqual(['line1', 'modified', 'line3'])
    })

    it('should apply hunk with offset', () => {
      const lines = ['header', 'line1', 'line2', 'line3']
      const hunk: PatchHunk = {
        oldStart: 2,  // 1-indexed, refers to 'line1'
        oldCount: 2,
        newStart: 2,
        newCount: 2,
        lines: [
          { type: 'context', content: 'line1' },
          { type: 'deletion', content: 'line2' },
          { type: 'addition', content: 'modified' },
        ]
      }

      const result = applyHunk(lines, hunk, 0)

      expect(result.success).toBe(true)
      expect(result.lines).toEqual(['header', 'line1', 'modified', 'line3'])
    })
  })

  describe('Check mode (--check)', () => {
    it('should succeed when patch would apply cleanly', () => {
      const content = 'line1\nline2\nline3'
      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: 'file.txt',
        hunks: [{
          oldStart: 1,
          oldCount: 3,
          newStart: 1,
          newCount: 3,
          lines: [
            { type: 'context', content: 'line1' },
            { type: 'deletion', content: 'line2' },
            { type: 'addition', content: 'modified' },
            { type: 'context', content: 'line3' },
          ]
        }]
      }

      const result = applyPatch(content, patch, { checkOnly: true })

      expect(result.success).toBe(true)
      expect(result.content).toBe(content) // Content unchanged in check mode
    })

    it('should fail when patch would not apply', () => {
      const content = 'completely different content'
      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: 'file.txt',
        hunks: [{
          oldStart: 1,
          oldCount: 3,
          newStart: 1,
          newCount: 3,
          lines: [
            { type: 'context', content: 'line1' },
            { type: 'deletion', content: 'line2' },
            { type: 'addition', content: 'modified' },
            { type: 'context', content: 'line3' },
          ]
        }]
      }

      const result = applyPatch(content, patch, { checkOnly: true })

      expect(result.success).toBe(false)
    })
  })
})

// ============================================================================
// Reverse Patch Tests
// ============================================================================

describe('Reverse Patch', () => {
  describe('reversePatch', () => {
    it('should reverse additions and deletions', () => {
      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: 'file.txt',
        hunks: [{
          oldStart: 1,
          oldCount: 2,
          newStart: 1,
          newCount: 3,
          lines: [
            { type: 'context', content: 'line1' },
            { type: 'deletion', content: 'old' },
            { type: 'addition', content: 'new' },
          ]
        }]
      }

      const reversed = reversePatch(patch)

      const lines = reversed.hunks[0].lines
      expect(lines[0].type).toBe('context')
      expect(lines[1].type).toBe('deletion')
      expect(lines[1].content).toBe('new')
      expect(lines[2].type).toBe('addition')
      expect(lines[2].content).toBe('old')
    })

    it('should swap old and new paths', () => {
      const patch: Patch = {
        oldPath: 'old-name.txt',
        newPath: 'new-name.txt',
        hunks: []
      }

      const reversed = reversePatch(patch)

      expect(reversed.oldPath).toBe('new-name.txt')
      expect(reversed.newPath).toBe('old-name.txt')
    })

    it('should swap hunk line counts', () => {
      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: 'file.txt',
        hunks: [{
          oldStart: 1,
          oldCount: 3,
          newStart: 1,
          newCount: 5,
          lines: []
        }]
      }

      const reversed = reversePatch(patch)

      expect(reversed.hunks[0].oldCount).toBe(5)
      expect(reversed.hunks[0].newCount).toBe(3)
    })

    it('should reverse new file to deleted file', () => {
      const patch: Patch = {
        oldPath: null,
        newPath: 'new-file.txt',
        isNewFile: true,
        hunks: [{
          oldStart: 0,
          oldCount: 0,
          newStart: 1,
          newCount: 2,
          lines: [
            { type: 'addition', content: 'line1' },
            { type: 'addition', content: 'line2' },
          ]
        }]
      }

      const reversed = reversePatch(patch)

      expect(reversed.isDeletedFile).toBe(true)
      expect(reversed.isNewFile).toBeFalsy()
      expect(reversed.oldPath).toBe('new-file.txt')
      expect(reversed.newPath).toBeNull()
    })
  })

  describe('Apply reversed patch', () => {
    it('should undo a modification', () => {
      const original = 'line1\nline2\nline3'
      const modified = 'line1\nmodified\nline3'

      const patch: Patch = {
        oldPath: 'file.txt',
        newPath: 'file.txt',
        hunks: [{
          oldStart: 1,
          oldCount: 3,
          newStart: 1,
          newCount: 3,
          lines: [
            { type: 'context', content: 'line1' },
            { type: 'deletion', content: 'line2' },
            { type: 'addition', content: 'modified' },
            { type: 'context', content: 'line3' },
          ]
        }]
      }

      const reversed = reversePatch(patch)
      const result = applyPatch(modified, reversed)

      expect(result.success).toBe(true)
      expect(result.content).toBe(original)
    })
  })
})

// ============================================================================
// Edge Cases
// ============================================================================

describe('Edge Cases', () => {
  it('should handle empty file', () => {
    const patch: Patch = {
      oldPath: null,
      newPath: 'new.txt',
      isNewFile: true,
      hunks: [{
        oldStart: 0,
        oldCount: 0,
        newStart: 1,
        newCount: 1,
        lines: [
          { type: 'addition', content: 'first line' },
        ]
      }]
    }

    const result = applyPatch('', patch)

    expect(result.success).toBe(true)
    expect(result.content).toBe('first line')
  })

  it('should handle patch with only context lines', () => {
    const content = 'line1\nline2\nline3'
    const patch: Patch = {
      oldPath: 'file.txt',
      newPath: 'file.txt',
      hunks: [{
        oldStart: 1,
        oldCount: 3,
        newStart: 1,
        newCount: 3,
        lines: [
          { type: 'context', content: 'line1' },
          { type: 'context', content: 'line2' },
          { type: 'context', content: 'line3' },
        ]
      }]
    }

    const result = applyPatch(content, patch)

    expect(result.success).toBe(true)
    expect(result.content).toBe(content)
  })

  it('should handle binary patches gracefully', () => {
    const patchText = `diff --git a/image.png b/image.png
Binary files a/image.png and b/image.png differ
`
    const patches = parsePatch(patchText)

    expect(patches).toHaveLength(1)
    expect(patches[0].isBinary).toBe(true)
  })

  it('should handle no newline at end of file markers', () => {
    const patchText = `--- a/file.txt
+++ b/file.txt
@@ -1,2 +1,2 @@
 line1
-line2
\\ No newline at end of file
+modified
\\ No newline at end of file
`
    const patches = parsePatch(patchText)

    expect(patches).toHaveLength(1)
    expect(patches[0].hunks[0].lines.some(l => l.noNewline)).toBe(true)
  })

  it('should handle windows line endings', () => {
    const content = 'line1\r\nline2\r\nline3'
    const patch: Patch = {
      oldPath: 'file.txt',
      newPath: 'file.txt',
      hunks: [{
        oldStart: 1,
        oldCount: 3,
        newStart: 1,
        newCount: 3,
        lines: [
          { type: 'context', content: 'line1' },
          { type: 'deletion', content: 'line2' },
          { type: 'addition', content: 'modified' },
          { type: 'context', content: 'line3' },
        ]
      }]
    }

    const result = applyPatch(content, patch)

    expect(result.success).toBe(true)
  })

  it('should preserve trailing newline', () => {
    const content = 'line1\nline2\nline3\n'
    const patch: Patch = {
      oldPath: 'file.txt',
      newPath: 'file.txt',
      hunks: [{
        oldStart: 2,
        oldCount: 1,
        newStart: 2,
        newCount: 1,
        lines: [
          { type: 'deletion', content: 'line2' },
          { type: 'addition', content: 'modified' },
        ]
      }]
    }

    const result = applyPatch(content, patch)

    expect(result.success).toBe(true)
    expect(result.content?.endsWith('\n')).toBe(true)
  })
})
