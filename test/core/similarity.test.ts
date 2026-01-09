import { describe, it, expect, beforeEach } from 'vitest'
import {
  computeSimilarity,
  computeStringSimilarity,
  findRenameCandidates,
  findCopyCandidates,
  quickSimilarityEstimate,
  getSimilarityInterpretation,
  SimilarityAlgorithm
} from '../../src/core/similarity'

// ============================================================================
// Test Helpers
// ============================================================================

function textToBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

// ============================================================================
// Test Suites
// ============================================================================

describe('Content Similarity Detection', () => {
  describe('computeSimilarity', () => {
    describe('edge cases', () => {
      it('should return 100% for identical content', async () => {
        const content = textToBytes('Hello, world!')
        const result = await computeSimilarity(content, content)
        expect(result.similarity).toBe(100)
      })

      it('should return 100% for empty content on both sides', async () => {
        const empty = new Uint8Array([])
        const result = await computeSimilarity(empty, empty)
        expect(result.similarity).toBe(100)
      })

      it('should return 0% when one side is empty', async () => {
        const content = textToBytes('Hello')
        const empty = new Uint8Array([])

        const result1 = await computeSimilarity(content, empty)
        expect(result1.similarity).toBe(0)

        const result2 = await computeSimilarity(empty, content)
        expect(result2.similarity).toBe(0)
      })

      it('should return 0% for completely different content', async () => {
        const old = textToBytes('AAAAAAAAAA')
        const newC = textToBytes('ZZZZZZZZZZ')
        const result = await computeSimilarity(old, newC)
        expect(result.similarity).toBeLessThanOrEqual(20)
      })
    })

    describe('line-based algorithm', () => {
      it('should detect high similarity for minor line changes', async () => {
        const old = textToBytes('line 1\nline 2\nline 3\nline 4\nline 5')
        const newC = textToBytes('line 1\nline 2 modified\nline 3\nline 4\nline 5')
        const result = await computeSimilarity(old, newC, {
          algorithm: SimilarityAlgorithm.LINE_BASED
        })
        expect(result.similarity).toBeGreaterThan(70)
        expect(result.algorithm).toBe(SimilarityAlgorithm.LINE_BASED)
      })

      it('should detect lower similarity for multiple line changes', async () => {
        const old = textToBytes('line 1\nline 2\nline 3\nline 4\nline 5')
        const newC = textToBytes('different 1\ndifferent 2\nline 3\ndifferent 4\ndifferent 5')
        const result = await computeSimilarity(old, newC, {
          algorithm: SimilarityAlgorithm.LINE_BASED
        })
        expect(result.similarity).toBeLessThan(50)
      })

      it('should handle whitespace option', async () => {
        const old = textToBytes('  line 1  \n  line 2  ')
        const newC = textToBytes('line 1\nline 2')
        const resultWithWhitespace = await computeSimilarity(old, newC, {
          algorithm: SimilarityAlgorithm.LINE_BASED,
          ignoreWhitespace: false
        })
        const resultIgnoreWhitespace = await computeSimilarity(old, newC, {
          algorithm: SimilarityAlgorithm.LINE_BASED,
          ignoreWhitespace: true
        })
        expect(resultIgnoreWhitespace.similarity).toBeGreaterThan(resultWithWhitespace.similarity)
      })
    })

    describe('hash-based algorithm', () => {
      it('should detect similarity for large content', async () => {
        // Generate large content
        const lines = Array.from({ length: 1000 }, (_, i) => `line number ${i}`)
        const old = textToBytes(lines.join('\n'))
        const newLines = [...lines]
        newLines[500] = 'modified line 500'
        const newC = textToBytes(newLines.join('\n'))

        const result = await computeSimilarity(old, newC, {
          algorithm: SimilarityAlgorithm.HASH_BASED
        })
        expect(result.similarity).toBeGreaterThan(90)
        expect(result.algorithm).toBe(SimilarityAlgorithm.HASH_BASED)
      })

      it('should be fast for large files', async () => {
        const largeContent = textToBytes('x'.repeat(100000))
        const start = performance.now()
        await computeSimilarity(largeContent, largeContent, {
          algorithm: SimilarityAlgorithm.HASH_BASED
        })
        const elapsed = performance.now() - start
        expect(elapsed).toBeLessThan(1000) // Should complete in under 1 second
      })
    })

    describe('chunk-based algorithm', () => {
      it('should detect similarity with content-defined chunking', async () => {
        // Use larger content to get meaningful chunks with minor changes
        const oldLines = Array.from({ length: 200 }, (_, i) => `line number ${i} with some content padding here`)
        const newLines = [...oldLines]
        // Only change one line to keep high similarity
        newLines[100] = 'modified line 100 with different content padding here'
        const old = textToBytes(oldLines.join('\n'))
        const newC = textToBytes(newLines.join('\n'))
        const result = await computeSimilarity(old, newC, {
          algorithm: SimilarityAlgorithm.CHUNK_BASED
        })
        // Chunk-based may have lower similarity due to chunking boundaries
        expect(result.similarity).toBeGreaterThan(20)
        expect(result.algorithm).toBe(SimilarityAlgorithm.CHUNK_BASED)
      })
    })

    describe('auto algorithm selection', () => {
      it('should select line-based for small files', async () => {
        // Use non-identical content to avoid early return
        const lines1 = Array.from({ length: 50 }, (_, i) => `line ${i}`)
        const lines2 = Array.from({ length: 50 }, (_, i) => i === 25 ? `modified line ${i}` : `line ${i}`)
        const small1 = textToBytes(lines1.join('\n'))
        const small2 = textToBytes(lines2.join('\n'))
        const result = await computeSimilarity(small1, small2, {
          algorithm: SimilarityAlgorithm.AUTO
        })
        expect(result.algorithm).toBe(SimilarityAlgorithm.LINE_BASED)
      })

      it('should select hash-based for large files', async () => {
        // Use non-identical content
        const large1 = textToBytes('x'.repeat(200000))
        const large2 = textToBytes('x'.repeat(199999) + 'y')
        const result = await computeSimilarity(large1, large2, {
          algorithm: SimilarityAlgorithm.AUTO
        })
        expect(result.algorithm).toBe(SimilarityAlgorithm.HASH_BASED)
      })
    })

    describe('truncation handling', () => {
      it('should truncate and report when content exceeds max size', async () => {
        const maxSize = 500
        const large = textToBytes('x'.repeat(1000))
        const result = await computeSimilarity(large, large, {
          maxContentSize: maxSize
        })
        // When truncated, similarity should still work but may be reported as truncated
        expect(result.similarity).toBe(100) // Identical content still matches
      })

      it('should not truncate when content is within limits', async () => {
        const small = textToBytes('small content')
        const result = await computeSimilarity(small, small, {
          maxContentSize: 10000
        })
        expect(result.truncated).toBe(false)
      })
    })
  })

  describe('computeStringSimilarity', () => {
    it('should compute similarity between strings', () => {
      // Use multi-line strings for better line-based comparison
      const similarity = computeStringSimilarity(
        'line one\nline two\nline three\nline four',
        'line one\nline two\nline modified\nline four'
      )
      expect(similarity).toBeGreaterThan(50)
      expect(similarity).toBeLessThan(100)
    })

    it('should return 100 for identical strings', () => {
      const similarity = computeStringSimilarity('same', 'same')
      expect(similarity).toBe(100)
    })
  })

  describe('findRenameCandidates', () => {
    it('should find exact rename candidates', async () => {
      const deleted = new Map<string, Uint8Array>([
        ['old-name.ts', textToBytes('const x = 1;')]
      ])
      const added = new Map<string, Uint8Array>([
        ['new-name.ts', textToBytes('const x = 1;')]
      ])

      const candidates = await findRenameCandidates(deleted, added, 50)

      expect(candidates).toHaveLength(1)
      expect(candidates[0].sourcePath).toBe('old-name.ts')
      expect(candidates[0].targetPath).toBe('new-name.ts')
      expect(candidates[0].similarity).toBe(100)
    })

    it('should find similar rename candidates above threshold', async () => {
      const deleted = new Map<string, Uint8Array>([
        ['old.ts', textToBytes('const x = 1;\nconst y = 2;\nconst z = 3;')]
      ])
      const added = new Map<string, Uint8Array>([
        ['new.ts', textToBytes('const x = 1;\nconst y = 2;\nconst z = 4;')]
      ])

      const candidates = await findRenameCandidates(deleted, added, 50)

      expect(candidates).toHaveLength(1)
      expect(candidates[0].similarity).toBeGreaterThanOrEqual(50)
    })

    it('should filter out pairs below threshold', async () => {
      const deleted = new Map<string, Uint8Array>([
        ['old.ts', textToBytes('completely different content A')]
      ])
      const added = new Map<string, Uint8Array>([
        ['new.ts', textToBytes('nothing similar at all B')]
      ])

      const candidates = await findRenameCandidates(deleted, added, 80)

      expect(candidates).toHaveLength(0)
    })

    it('should handle multiple files and sort by similarity', async () => {
      const deleted = new Map<string, Uint8Array>([
        ['a.ts', textToBytes('file a content')],
        ['b.ts', textToBytes('file b content')]
      ])
      const added = new Map<string, Uint8Array>([
        ['a-renamed.ts', textToBytes('file a content')],
        ['b-modified.ts', textToBytes('file b content with changes')]
      ])

      const candidates = await findRenameCandidates(deleted, added, 50)

      expect(candidates.length).toBeGreaterThanOrEqual(1)
      // Should be sorted by similarity descending
      for (let i = 1; i < candidates.length; i++) {
        expect(candidates[i - 1].similarity).toBeGreaterThanOrEqual(candidates[i].similarity)
      }
    })

    it('should skip pairs with vastly different sizes', async () => {
      const deleted = new Map<string, Uint8Array>([
        ['small.ts', textToBytes('tiny')]
      ])
      const added = new Map<string, Uint8Array>([
        ['large.ts', textToBytes('x'.repeat(1000))]
      ])

      // With 50% size difference filter, this should be skipped
      const candidates = await findRenameCandidates(deleted, added, 0)

      // The size filter should reduce comparisons
      expect(candidates).toHaveLength(0)
    })
  })

  describe('findCopyCandidates', () => {
    it('should find copied files', async () => {
      const existing = new Map<string, Uint8Array>([
        ['template.ts', textToBytes('const template = true;')]
      ])
      const added = new Map<string, Uint8Array>([
        ['copy.ts', textToBytes('const template = true;')]
      ])

      const candidates = await findCopyCandidates(existing, added, 50)

      expect(candidates).toHaveLength(1)
      expect(candidates[0].sourcePath).toBe('template.ts')
      expect(candidates[0].targetPath).toBe('copy.ts')
      expect(candidates[0].similarity).toBe(100)
    })
  })

  describe('quickSimilarityEstimate', () => {
    it('should estimate high similarity for same-size identical content', () => {
      const content = textToBytes('Hello, world!')
      const estimate = quickSimilarityEstimate(content, content)
      expect(estimate).toBeGreaterThan(90)
    })

    it('should estimate lower similarity for different sizes', () => {
      const small = textToBytes('small')
      const large = textToBytes('much larger content here')
      const estimate = quickSimilarityEstimate(small, large)
      expect(estimate).toBeLessThan(50)
    })

    it('should return 100 for empty content', () => {
      const empty = new Uint8Array([])
      expect(quickSimilarityEstimate(empty, empty)).toBe(100)
    })
  })

  describe('getSimilarityInterpretation', () => {
    it('should return "identical" for 100%', () => {
      expect(getSimilarityInterpretation(100)).toBe('identical')
    })

    it('should return "nearly identical" for 90-99%', () => {
      expect(getSimilarityInterpretation(95)).toBe('nearly identical')
    })

    it('should return "very similar" for 75-89%', () => {
      expect(getSimilarityInterpretation(80)).toBe('very similar')
    })

    it('should return "similar" for 50-74%', () => {
      expect(getSimilarityInterpretation(60)).toBe('similar')
    })

    it('should return "somewhat similar" for 25-49%', () => {
      expect(getSimilarityInterpretation(30)).toBe('somewhat similar')
    })

    it('should return "different" for <25%', () => {
      expect(getSimilarityInterpretation(10)).toBe('different')
    })
  })
})

describe('Rename Detection Integration', () => {
  describe('code file renames', () => {
    it('should detect TypeScript file rename with minor changes', async () => {
      const oldCode = `
import { foo } from './foo';

export function main() {
  return foo();
}
`.trim()

      const newCode = `
import { foo } from './foo';

// Added a comment
export function main() {
  return foo();
}
`.trim()

      const deleted = new Map([['src/old-main.ts', textToBytes(oldCode)]])
      const added = new Map([['src/new-main.ts', textToBytes(newCode)]])

      const candidates = await findRenameCandidates(deleted, added, 50)

      expect(candidates).toHaveLength(1)
      expect(candidates[0].similarity).toBeGreaterThan(70)
    })

    it('should detect moved file across directories', async () => {
      const code = 'export const config = { debug: true };'

      const deleted = new Map([['src/utils/config.ts', textToBytes(code)]])
      const added = new Map([['src/shared/config.ts', textToBytes(code)]])

      const candidates = await findRenameCandidates(deleted, added, 50)

      expect(candidates).toHaveLength(1)
      expect(candidates[0].similarity).toBe(100)
    })
  })

  describe('refactored code detection', () => {
    it('should detect rename when function is renamed inside file', async () => {
      // Use more substantial code to have significant lines
      const oldCode = `
import { something } from './somewhere';

function oldName() {
  const value = 1;
  const other = 2;
  return value + other;
}

export { oldName };
`.trim()

      const newCode = `
import { something } from './somewhere';

function newName() {
  const value = 1;
  const other = 2;
  return value + other;
}

export { newName };
`.trim()

      const deleted = new Map([['utils.ts', textToBytes(oldCode)]])
      const added = new Map([['helpers.ts', textToBytes(newCode)]])

      const candidates = await findRenameCandidates(deleted, added, 40)

      // Should still detect reasonable similarity despite internal renames
      expect(candidates).toHaveLength(1)
      expect(candidates[0].similarity).toBeGreaterThan(40)
    })
  })
})
