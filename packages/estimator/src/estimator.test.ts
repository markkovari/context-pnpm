import { describe, it, expect } from 'vitest'
import {
  savings,
  shouldExtract,
  shouldInline,
  shouldMerge,
  shouldSplit,
  PACKAGE_OVERHEAD_TOKENS,
} from './decisions.ts'
import { deriveScope, derivePackageName } from './scorer.ts'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'

const __dirname = dirname(fileURLToPath(import.meta.url))

// ─── decisions.ts ────────────────────────────────────────────────────────────

describe('savings()', () => {
  it('returns (total - surface) * importers', () => {
    expect(savings(1000, 100, 5)).toBe(4500)
  })

  it('returns 0 when total equals surface', () => {
    expect(savings(200, 200, 10)).toBe(0)
  })
})

describe('shouldExtract()', () => {
  it('returns true when savings exceed overhead', () => {
    // (1000 - 100) * 5 = 4500 > 60
    expect(shouldExtract(1000, 100, 5)).toBe(true)
  })

  it('returns false when savings equal overhead', () => {
    // (100 - 88) * 5 = 60 — not strictly greater
    expect(shouldExtract(100, 88, 5)).toBe(false)
  })

  it('returns false when savings are below overhead', () => {
    expect(shouldExtract(80, 75, 2)).toBe(false) // 10 < 60
  })
})

describe('shouldInline()', () => {
  it('is the exact complement of shouldExtract', () => {
    const cases = [
      [1000, 100, 5],
      [100, 88, 5],
      [80, 75, 2],
      [500, 50, 1],
    ] as const
    for (const [t, s, i] of cases) {
      expect(shouldInline(t, s, i)).toBe(!shouldExtract(t, s, i))
    }
  })
})

describe('shouldMerge()', () => {
  it('merges when all importers overlap and merged surface is similar', () => {
    // A: 500 tokens, 50 surface, 10 importers
    // B: 400 tokens, 40 surface, 10 importers
    // AB: 90 surface, 10 intersection (all importers use both)
    // mergedSavings = (500+400-90)*10 = 8100
    // separateSavings = (500-50)*10 + (400-40)*10 = 4500+3600 = 8100
    // 8100 + 60 > 8100 → true
    expect(shouldMerge(500, 50, 10, 400, 40, 10, 90, 10)).toBe(true)
  })

  it('does not merge when importers barely overlap', () => {
    // A: 1000 tokens, 100 surface, 20 importers
    // B: 1000 tokens, 100 surface, 20 importers
    // AB: 200 surface, 1 intersection (almost no overlap)
    // mergedSavings = (2000-200)*1 = 1800
    // separateSavings = (900*20) + (900*20) = 36000
    // 1800 + 60 = 1860 < 36000 → false
    expect(shouldMerge(1000, 100, 20, 1000, 100, 20, 200, 1)).toBe(false)
  })
})

describe('shouldSplit()', () => {
  it('splits when the two halves each save more than the whole minus overhead', () => {
    // P saves 5000 total
    // PA: (600-50)*8 = 4400, PB: (600-50)*8 = 4400
    // 4400 + 4400 - 60 = 8740 > 5000 → true
    expect(shouldSplit(600, 50, 8, 600, 50, 8, 5000)).toBe(true)
  })

  it('does not split when split adds no benefit', () => {
    // P saves 4000
    // PA: 100, PB: 100
    // 100 + 100 - 60 = 140 < 4000 → false
    expect(shouldSplit(50, 45, 2, 50, 45, 2, 4000)).toBe(false)
  })
})

describe('PACKAGE_OVERHEAD_TOKENS', () => {
  it('is a positive integer', () => {
    expect(PACKAGE_OVERHEAD_TOKENS).toBeGreaterThan(0)
    expect(Number.isInteger(PACKAGE_OVERHEAD_TOKENS)).toBe(true)
  })
})

// ─── scorer.ts ───────────────────────────────────────────────────────────────

describe('deriveScope()', () => {
  const tmpDir = resolve(__dirname, '__tmp_scope_test')

  it('derives scope from unscoped package name', () => {
    mkdirSync(tmpDir, { recursive: true })
    writeFileSync(resolve(tmpDir, 'package.json'), JSON.stringify({ name: 'my-app' }))
    expect(deriveScope(tmpDir)).toBe('@my-app')
    rmSync(tmpDir, { recursive: true })
  })

  it('keeps org from scoped package name', () => {
    mkdirSync(tmpDir, { recursive: true })
    writeFileSync(resolve(tmpDir, 'package.json'), JSON.stringify({ name: '@acme/platform' }))
    expect(deriveScope(tmpDir)).toBe('@acme')
    rmSync(tmpDir, { recursive: true })
  })

  it('falls back to @workspace when no package.json', () => {
    expect(deriveScope('/nonexistent/path/xyz')).toBe('@workspace')
  })
})

describe('derivePackageName()', () => {
  it('uses first path segment below root', () => {
    expect(derivePackageName('/project/src/utils/date.ts', '/project', '@my-app')).toBe('@my-app/utils')
  })

  it('strips leading src/', () => {
    expect(derivePackageName('/project/src/api/client.ts', '/project', '@my-app')).toBe('@my-app/api')
  })

  it('uses filename for flat files', () => {
    expect(derivePackageName('/project/helpers.ts', '/project', '@my-app')).toBe('@my-app/helpers')
  })

  it('uses top-level lib dir for nested paths', () => {
    expect(derivePackageName('/project/src/libs/auth/token.ts', '/project', '@my-app')).toBe('@my-app/libs')
  })
})
