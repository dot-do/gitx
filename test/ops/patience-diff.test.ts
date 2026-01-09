import { describe, it, expect } from 'vitest'
import {
  computePatienceDiff,
  computePatienceUnifiedDiff,
  toUnifiedDiff,
  formatPatienceDiff,
  shouldUsePatienceDiff,
  type PatienceDiffResult,
  type DiffHunk,
} from '../../src/ops/patience-diff'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Helper to extract operation types from diff result
 */
function getOpTypes(result: PatienceDiffResult): string[] {
  return result.ops.map(op => op.type)
}

/**
 * Helper to count operations by type
 */
function countOps(result: PatienceDiffResult): { equal: number; insert: number; delete: number } {
  const counts = { equal: 0, insert: 0, delete: 0 }
  for (const op of result.ops) {
    counts[op.type]++
  }
  return counts
}

// ============================================================================
// Core Algorithm Tests
// ============================================================================

describe('Patience Diff Algorithm', () => {
  // ==========================================================================
  // Basic Functionality
  // ==========================================================================

  describe('Basic functionality', () => {
    it('should return empty ops for identical sequences', () => {
      const lines = ['a', 'b', 'c']
      const result = computePatienceDiff(lines, lines)

      // All operations should be 'equal'
      expect(result.ops.every(op => op.type === 'equal')).toBe(true)
      expect(countOps(result).equal).toBe(3)
    })

    it('should detect all additions for empty old sequence', () => {
      const oldLines: string[] = []
      const newLines = ['a', 'b', 'c']

      const result = computePatienceDiff(oldLines, newLines)

      expect(result.ops).toHaveLength(1)
      expect(result.ops[0].type).toBe('insert')
      expect(result.ops[0].lines).toEqual(['a', 'b', 'c'])
    })

    it('should detect all deletions for empty new sequence', () => {
      const oldLines = ['a', 'b', 'c']
      const newLines: string[] = []

      const result = computePatienceDiff(oldLines, newLines)

      expect(result.ops).toHaveLength(1)
      expect(result.ops[0].type).toBe('delete')
      expect(result.ops[0].lines).toEqual(['a', 'b', 'c'])
    })

    it('should detect single line change', () => {
      const oldLines = ['a', 'b', 'c']
      const newLines = ['a', 'X', 'c']

      const result = computePatienceDiff(oldLines, newLines)

      // Should have equal 'a', delete 'b', insert 'X', equal 'c'
      const counts = countOps(result)
      expect(counts.equal).toBe(2) // 'a' and 'c'
      expect(counts.delete).toBe(1) // 'b'
      expect(counts.insert).toBe(1) // 'X'
    })

    it('should handle multiple changes', () => {
      const oldLines = ['a', 'b', 'c', 'd', 'e']
      const newLines = ['a', 'X', 'c', 'Y', 'e']

      const result = computePatienceDiff(oldLines, newLines)

      // Unique lines: 'a', 'c', 'e' should be anchors
      const counts = countOps(result)
      expect(counts.equal).toBeGreaterThanOrEqual(3)
    })
  })

  // ==========================================================================
  // Unique Line Anchoring
  // ==========================================================================

  describe('Unique line anchoring', () => {
    it('should use unique lines as anchors', () => {
      const oldLines = [
        'function foo() {',
        '  return 1;',
        '}'
      ]
      const newLines = [
        'function foo() {',
        '  return 2;',
        '}'
      ]

      const result = computePatienceDiff(oldLines, newLines)

      // 'function foo() {' and '}' are unique and should be equal
      const equalOps = result.ops.filter(op => op.type === 'equal')
      expect(equalOps.some(op => op.lines.includes('function foo() {'))).toBe(true)
      expect(equalOps.some(op => op.lines.includes('}'))).toBe(true)
    })

    it('should handle repeated lines correctly', () => {
      const oldLines = [
        '{',
        '  a',
        '}',
        '{',
        '  b',
        '}'
      ]
      const newLines = [
        '{',
        '  a',
        '  extra',
        '}',
        '{',
        '  b',
        '}'
      ]

      const result = computePatienceDiff(oldLines, newLines)

      // '  a' and '  b' are unique anchors
      // The braces '{' and '}' appear multiple times so aren't anchors
      const insertOps = result.ops.filter(op => op.type === 'insert')
      expect(insertOps.some(op => op.lines.includes('  extra'))).toBe(true)
    })

    it('should find optimal alignment with unique anchors', () => {
      // Classic patience diff example
      const oldLines = [
        'void func1() {',
        '    x += 1',
        '}',
        '',
        'void func2() {',
        '    x += 2',
        '}'
      ]
      const newLines = [
        'void func1() {',
        '    x += 1',
        '}',
        '',
        'void functhreealiased() {',
        '    x += 3',
        '}',
        '',
        'void func2() {',
        '    x += 2',
        '}'
      ]

      const result = computePatienceDiff(oldLines, newLines)

      // Patience should anchor on unique function signatures
      // and show the new function as an insertion rather than
      // showing it as modifications to func2
      const insertOps = result.ops.filter(op => op.type === 'insert')
      expect(insertOps.some(op =>
        op.lines.some(l => l.includes('functhreealiased'))
      )).toBe(true)
    })
  })

  // ==========================================================================
  // Longest Increasing Subsequence
  // ==========================================================================

  describe('Longest Increasing Subsequence', () => {
    it('should handle lines that move position', () => {
      const oldLines = ['a', 'b', 'c', 'd']
      const newLines = ['d', 'a', 'b', 'c']

      const result = computePatienceDiff(oldLines, newLines)

      // Should detect 'd' moved to front
      expect(result.ops.length).toBeGreaterThan(0)
    })

    it('should find longest common anchor sequence', () => {
      const oldLines = ['1', '2', '3', '4', '5']
      const newLines = ['5', '1', '2', '3', '4']

      const result = computePatienceDiff(oldLines, newLines)

      // LIS of anchors should be '1', '2', '3', '4' (length 4)
      const equalOps = result.ops.filter(op => op.type === 'equal')
      expect(equalOps.length).toBeGreaterThanOrEqual(4)
    })
  })

  // ==========================================================================
  // Edge Cases
  // ==========================================================================

  describe('Edge cases', () => {
    it('should handle single line sequences', () => {
      const oldLines = ['only line']
      const newLines = ['only line']

      const result = computePatienceDiff(oldLines, newLines)

      expect(result.ops).toHaveLength(1)
      expect(result.ops[0].type).toBe('equal')
    })

    it('should handle completely different content', () => {
      const oldLines = ['a', 'b', 'c']
      const newLines = ['x', 'y', 'z']

      const result = computePatienceDiff(oldLines, newLines)

      // No unique matches, so should fall back to LCS
      const counts = countOps(result)
      expect(counts.delete).toBeGreaterThan(0)
      expect(counts.insert).toBeGreaterThan(0)
    })

    it('should handle empty lines', () => {
      const oldLines = ['', 'a', '', 'b', '']
      const newLines = ['', 'a', '', 'c', '']

      const result = computePatienceDiff(oldLines, newLines)

      // Empty lines appear multiple times so aren't anchors
      // 'a' is unique and should be anchor
      expect(result.ops.some(op =>
        op.type === 'equal' && op.lines.includes('a')
      )).toBe(true)
    })

    it('should handle whitespace variations', () => {
      const oldLines = ['  a', 'b  ', '  c  ']
      const newLines = ['  a', 'b  ', '  d  ']

      const result = computePatienceDiff(oldLines, newLines)

      const equalOps = result.ops.filter(op => op.type === 'equal')
      expect(equalOps.length).toBeGreaterThanOrEqual(2)
    })

    it('should handle very long sequences', () => {
      const oldLines = Array.from({ length: 1000 }, (_, i) => `line${i}`)
      const newLines = [...oldLines]
      newLines[500] = 'modified'

      const result = computePatienceDiff(oldLines, newLines)

      expect(result.ops.length).toBeGreaterThan(0)
      const counts = countOps(result)
      expect(counts.delete).toBe(1)
      expect(counts.insert).toBe(1)
    })
  })

  // ==========================================================================
  // Options
  // ==========================================================================

  describe('Options', () => {
    it('should ignore whitespace when option is set', () => {
      const oldLines = ['  a', 'b', 'c  ']
      const newLines = ['a', 'b', 'c']

      const result = computePatienceDiff(oldLines, newLines, { ignoreWhitespace: true })

      // With whitespace ignored, all lines should match
      expect(result.ops.every(op => op.type === 'equal')).toBe(true)
    })

    it('should ignore case when option is set', () => {
      const oldLines = ['ABC', 'def', 'GHI']
      const newLines = ['abc', 'DEF', 'ghi']

      const result = computePatienceDiff(oldLines, newLines, { ignoreCase: true })

      // With case ignored, all lines should match
      expect(result.ops.every(op => op.type === 'equal')).toBe(true)
    })

    it('should fall back to LCS when no unique anchors and fallbackToLCS is true', () => {
      const oldLines = ['a', 'a', 'a']
      const newLines = ['a', 'a', 'b']

      const result = computePatienceDiff(oldLines, newLines, { fallbackToLCS: true })

      expect(result.ops.length).toBeGreaterThan(0)
    })

    it('should not use LCS when fallbackToLCS is false', () => {
      const oldLines = ['a', 'a', 'a']
      const newLines = ['a', 'a', 'b']

      const result = computePatienceDiff(oldLines, newLines, { fallbackToLCS: false })

      // Without LCS fallback, should do simple delete/insert
      expect(result.ops.length).toBeGreaterThan(0)
    })
  })
})

// ============================================================================
// Output Formatting Tests
// ============================================================================

describe('Patience Diff Output Formatting', () => {
  describe('toUnifiedDiff', () => {
    it('should generate unified diff hunks', () => {
      const oldLines = ['a', 'b', 'c']
      const newLines = ['a', 'X', 'c']

      const result = computePatienceDiff(oldLines, newLines)
      const hunks = toUnifiedDiff(result)

      expect(hunks).toBeInstanceOf(Array)
      expect(hunks.length).toBeGreaterThan(0)
    })

    it('should include correct line numbers in hunks', () => {
      const oldLines = ['a', 'b', 'c', 'd', 'e']
      const newLines = ['a', 'b', 'X', 'd', 'e']

      const result = computePatienceDiff(oldLines, newLines)
      const hunks = toUnifiedDiff(result, { contextLines: 1 })

      expect(hunks[0].oldStart).toBeGreaterThan(0)
      expect(hunks[0].newStart).toBeGreaterThan(0)
    })

    it('should respect context lines option', () => {
      const oldLines = Array.from({ length: 20 }, (_, i) => `line${i}`)
      const newLines = [...oldLines]
      newLines[10] = 'modified'

      const result = computePatienceDiff(oldLines, newLines)

      const hunks3 = toUnifiedDiff(result, { contextLines: 3 })
      const hunks1 = toUnifiedDiff(result, { contextLines: 1 })

      // More context means more lines in hunk
      if (hunks3.length > 0 && hunks1.length > 0) {
        expect(hunks3[0].lines.length).toBeGreaterThanOrEqual(hunks1[0].lines.length)
      }
    })

    it('should return empty array for identical content', () => {
      const lines = ['a', 'b', 'c']
      const result = computePatienceDiff(lines, lines)
      const hunks = toUnifiedDiff(result)

      expect(hunks).toHaveLength(0)
    })
  })

  describe('formatPatienceDiff', () => {
    it('should format diff as string', () => {
      const oldLines = ['a', 'b', 'c']
      const newLines = ['a', 'X', 'c']

      const result = computePatienceDiff(oldLines, newLines)
      const formatted = formatPatienceDiff(result)

      expect(typeof formatted).toBe('string')
      expect(formatted).toContain('@@')
    })

    it('should include +/- prefixes', () => {
      const oldLines = ['a', 'b', 'c']
      const newLines = ['a', 'X', 'c']

      const result = computePatienceDiff(oldLines, newLines)
      const formatted = formatPatienceDiff(result)

      expect(formatted).toContain('-b')
      expect(formatted).toContain('+X')
    })

    it('should use space prefix for context lines', () => {
      const oldLines = ['a', 'b', 'c']
      const newLines = ['a', 'X', 'c']

      const result = computePatienceDiff(oldLines, newLines)
      const formatted = formatPatienceDiff(result)

      // Context lines start with space
      expect(formatted).toContain(' a')
      expect(formatted).toContain(' c')
    })
  })
})

// ============================================================================
// String-based API Tests
// ============================================================================

describe('String-based Patience Diff API', () => {
  describe('computePatienceUnifiedDiff', () => {
    it('should handle string content', () => {
      const oldContent = 'line1\nline2\nline3'
      const newContent = 'line1\nmodified\nline3'

      const hunks = computePatienceUnifiedDiff(oldContent, newContent)

      expect(hunks).toBeInstanceOf(Array)
      expect(hunks.length).toBeGreaterThan(0)
    })

    it('should handle empty old content (new file)', () => {
      const hunks = computePatienceUnifiedDiff('', 'new\ncontent')

      expect(hunks).toHaveLength(1)
      expect(hunks[0].oldCount).toBe(0)
      expect(hunks[0].lines.every(l => l.type === 'addition')).toBe(true)
    })

    it('should handle empty new content (deleted file)', () => {
      const hunks = computePatienceUnifiedDiff('old\ncontent', '')

      expect(hunks).toHaveLength(1)
      expect(hunks[0].newCount).toBe(0)
      expect(hunks[0].lines.every(l => l.type === 'deletion')).toBe(true)
    })

    it('should return empty array for both empty', () => {
      const hunks = computePatienceUnifiedDiff('', '')

      expect(hunks).toHaveLength(0)
    })

    it('should respect context option', () => {
      const oldContent = Array.from({ length: 20 }, (_, i) => `line${i}`).join('\n')
      const newContent = oldContent.replace('line10', 'modified')

      const hunks = computePatienceUnifiedDiff(oldContent, newContent, { context: 1 })

      expect(hunks.length).toBeGreaterThan(0)
    })
  })

  describe('shouldUsePatienceDiff', () => {
    it('should return true for content with unique anchors', () => {
      const oldContent = `function foo() {
  return 1;
}

function bar() {
  return 2;
}`
      const newContent = `function foo() {
  return 1;
}

function baz() {
  return 3;
}

function bar() {
  return 2;
}`

      const result = shouldUsePatienceDiff(oldContent, newContent)
      expect(result).toBe(true)
    })

    it('should return false for content without enough unique lines', () => {
      const oldContent = 'a\na\na'
      const newContent = 'a\na\nb'

      const result = shouldUsePatienceDiff(oldContent, newContent)
      expect(result).toBe(false)
    })
  })
})

// ============================================================================
// Integration with CLI diff.ts
// ============================================================================

describe('Integration with CLI diff command', () => {
  it('should match DiffHunk interface from diff.ts', () => {
    const hunks = computePatienceUnifiedDiff('a\nb\nc', 'a\nX\nc')

    for (const hunk of hunks) {
      expect(hunk).toHaveProperty('oldStart')
      expect(hunk).toHaveProperty('oldCount')
      expect(hunk).toHaveProperty('newStart')
      expect(hunk).toHaveProperty('newCount')
      expect(hunk).toHaveProperty('lines')
      expect(Array.isArray(hunk.lines)).toBe(true)
    }
  })

  it('should match DiffLine interface from diff.ts', () => {
    const hunks = computePatienceUnifiedDiff('a\nb\nc', 'a\nX\nc')

    for (const hunk of hunks) {
      for (const line of hunk.lines) {
        expect(line).toHaveProperty('type')
        expect(line).toHaveProperty('content')
        expect(['context', 'addition', 'deletion']).toContain(line.type)
        expect(typeof line.content).toBe('string')
      }
    }
  })
})

// ============================================================================
// Real-world Code Examples
// ============================================================================

describe('Real-world code examples', () => {
  it('should handle function insertion correctly', () => {
    const oldCode = `class Calculator {
  add(a, b) {
    return a + b;
  }

  subtract(a, b) {
    return a - b;
  }
}`

    const newCode = `class Calculator {
  add(a, b) {
    return a + b;
  }

  multiply(a, b) {
    return a * b;
  }

  subtract(a, b) {
    return a - b;
  }
}`

    const hunks = computePatienceUnifiedDiff(oldCode, newCode)

    // Should detect multiply as an insertion, not as modification of subtract
    const additionLines = hunks.flatMap(h => h.lines.filter(l => l.type === 'addition'))
    expect(additionLines.some(l => l.content.includes('multiply'))).toBe(true)

    // subtract should remain as context or equal, not modified
    const deletionLines = hunks.flatMap(h => h.lines.filter(l => l.type === 'deletion'))
    expect(deletionLines.every(l => !l.content.includes('subtract'))).toBe(true)
  })

  it('should handle import reordering', () => {
    const oldCode = `import { a } from 'a';
import { b } from 'b';
import { c } from 'c';`

    const newCode = `import { a } from 'a';
import { c } from 'c';
import { b } from 'b';`

    const hunks = computePatienceUnifiedDiff(oldCode, newCode)

    // All imports are unique so patience should track them as moves
    expect(hunks.length).toBeGreaterThan(0)
  })

  it('should handle blank line changes gracefully', () => {
    const oldCode = `function foo() {
  return 1;
}


function bar() {
  return 2;
}`

    const newCode = `function foo() {
  return 1;
}

function bar() {
  return 2;
}`

    const hunks = computePatienceUnifiedDiff(oldCode, newCode)

    // Should detect the blank line removal
    expect(hunks.length).toBeGreaterThan(0)
    const deletionLines = hunks.flatMap(h => h.lines.filter(l => l.type === 'deletion'))
    expect(deletionLines.some(l => l.content === '')).toBe(true)
  })
})
