import { describe, it, expect } from 'vitest'
import { resolve, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildGraph, freeEncoder } from '@context-pnpm/analyzer'
import { estimateSavings } from '@context-pnpm/estimator'
import { generatePackageSpecs, computeRewritesForSpec } from './index.ts'
import type { ImportGraph } from '@context-pnpm/analyzer'

const __dirname = dirname(fileURLToPath(import.meta.url))
const FIXTURE_DIR = resolve(__dirname, '../../../fixtures/sample-app')

function getImporters(spec: { sourceFilePath: string }, graph: ImportGraph): string[] {
  const node = graph.files.get(spec.sourceFilePath)
  return node ? [...node.importedBy] : []
}

describe('scaffolder integration — fixtures/sample-app', () => {
  it('identifies src/utils/format.ts as the top extraction candidate', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    // The fixture has 3 files importing src/utils/format.ts:
    //   api/client.ts, api/reports.ts, auth/session.ts
    expect(result.estimates.length).toBeGreaterThan(0)

    const topCandidate = result.estimates[0]!
    const rel = relative(FIXTURE_DIR, topCandidate.candidate.filePath)
    expect(rel).toBe('src/utils/format.ts')

    // It should be worth extracting (savings > PACKAGE_OVERHEAD_TOKENS)
    expect(topCandidate.netSavingsPerSession).toBeGreaterThan(0)
  })

  it('generates a PackageSpec for the format utility', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)

    // Should produce at least one spec
    expect(specs.length).toBeGreaterThan(0)

    // The format utility spec should be present
    const formatSpec = specs.find((s) =>
      relative(FIXTURE_DIR, s.sourceFilePath) === 'src/utils/format.ts'
    )
    expect(formatSpec).toBeDefined()

    // Package name should be derived from fixture's package.json name "@sample-app/core"
    // scope = "@sample-app", top-level dir = "utils" → "@sample-app/utils"
    expect(formatSpec!.packageName).toBe('@sample-app/utils')

    // Should re-export the symbols actually used externally
    const exportedNames = formatSpec!.usedExports
    expect(exportedNames).toContain('formatCurrency')
    expect(exportedNames).toContain('formatDate')
    expect(exportedNames).toContain('truncate')
    expect(exportedNames).toContain('pluralize')
    expect(exportedNames).toContain('toQueryString')
  })

  it('generates the correct index.ts content for the format utility', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)
    const formatSpec = specs.find((s) =>
      relative(FIXTURE_DIR, s.sourceFilePath) === 'src/utils/format.ts'
    )!

    const indexFile = formatSpec.files.find((f) => f.path.endsWith('index.ts'))
    expect(indexFile).toBeDefined()

    // The index.ts should export the used symbols
    const exportedNames = formatSpec.usedExports
    for (const name of exportedNames) {
      expect(indexFile!.content).toContain(name)
    }

    // It should import from the original source path
    expect(indexFile!.content).toContain('from ')
  })

  it('generates package.json with the correct name and workspace deps', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)
    const formatSpec = specs.find((s) =>
      relative(FIXTURE_DIR, s.sourceFilePath) === 'src/utils/format.ts'
    )!

    const pkgJsonFile = formatSpec.files.find((f) => f.path.endsWith('package.json'))
    expect(pkgJsonFile).toBeDefined()

    const pkgJson = JSON.parse(pkgJsonFile!.content) as {
      name: string
      type: string
      exports: Record<string, string>
    }
    expect(pkgJson.name).toBe('@sample-app/utils')
    expect(pkgJson.type).toBe('module')
    expect(pkgJson.exports).toEqual({ '.': './src/index.ts' })
  })

  it('computes import rewrites for files importing the format utility', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)
    const formatSpec = specs.find((s) =>
      relative(FIXTURE_DIR, s.sourceFilePath) === 'src/utils/format.ts'
    )!

    const importerPaths = getImporters(formatSpec, graph)
    // 3 files import format.ts: client.ts, reports.ts, session.ts
    expect(importerPaths.length).toBe(3)

    const rewrites = computeRewritesForSpec(formatSpec, importerPaths)
    // All 3 importers should have their relative path rewritten to @sample-app/utils
    expect(rewrites.length).toBe(3)

    for (const rw of rewrites) {
      expect(rw.newContent).toContain("from '@sample-app/utils'")
      expect(rw.newContent).not.toContain("from '../utils/format")
    }
  })

  it('estimate candidates match the scaffolded specs (same files)', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)

    const estimatedFiles = new Set(result.estimates.map((e: { candidate: { filePath: string } }) => e.candidate.filePath))
    const scaffoldedFiles = new Set(specs.map((s) => s.sourceFilePath))

    // Every file the estimator recommended should appear in the scaffold plan
    for (const filePath of estimatedFiles) {
      expect(scaffoldedFiles.has(filePath as string)).toBe(true)
    }
  })
})
