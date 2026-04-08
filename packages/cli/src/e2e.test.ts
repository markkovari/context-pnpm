/**
 * End-to-end tests against fixtures/sample-app.
 *
 * These tests exercise the full pipeline end-to-end without invoking the
 * CLI binary: they call the library functions directly and verify the
 * outputs that --apply would write to disk (without writing them).
 *
 * One test does a real write to a temp directory to verify the workspace
 * YAML update and file creation work correctly together.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { resolve, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, rmSync, existsSync, readFileSync, writeFileSync, cpSync } from 'node:fs'
import { buildGraph, freeEncoder } from '@context-pnpm/analyzer'
import { estimateSavings } from '@context-pnpm/estimator'
import {
  generatePackageSpecs,
  computeRewritesForSpec,
  formatDiff,
  countOperations,
  updateWorkspaceYaml,
} from '@context-pnpm/scaffolder'
import type { ImportGraph } from '@context-pnpm/analyzer'
import type { PackageSpec } from '@context-pnpm/scaffolder'

const __dirname = dirname(fileURLToPath(import.meta.url))
const FIXTURE_DIR = resolve(__dirname, '../../../fixtures/sample-app')
const TMP_DIR = resolve(__dirname, '../../../fixtures/_e2e_tmp')

function getImporters(spec: PackageSpec, graph: ImportGraph): string[] {
  const node = graph.files.get(spec.sourceFilePath)
  return node ? [...node.importedBy] : []
}

afterEach(() => {
  if (existsSync(TMP_DIR)) rmSync(TMP_DIR, { recursive: true, force: true })
})

describe('e2e: analyze → estimate → scaffold pipeline', () => {
  it('buildGraph finds all 5 source files in sample-app', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    freeEncoder()

    // index.ts + api/client.ts + api/reports.ts + auth/session.ts + utils/format.ts
    expect(graph.files.size).toBe(5)
  })

  it('estimateSavings recommends exactly format.ts for extraction', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    expect(result.estimates.length).toBe(1)
    expect(relative(FIXTURE_DIR, result.estimates[0]!.candidate.filePath)).toBe('src/utils/format.ts')
    expect(result.estimates[0]!.packageName).toBe('@sample-app/utils')
    expect(result.totalSavingsPerSession).toBeGreaterThan(0)
  })

  it('generatePackageSpecs produces 3 files per extracted package', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)
    expect(specs.length).toBe(1)

    const spec = specs[0]!
    expect(spec.files.length).toBe(3) // src/index.ts, package.json, tsconfig.json
    const fileNames = spec.files.map((f) => f.path.split('/').pop())
    expect(fileNames).toContain('index.ts')
    expect(fileNames).toContain('package.json')
    expect(fileNames).toContain('tsconfig.json')
  })

  it('generated package.json is valid JSON with correct fields', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)
    const pkgFile = specs[0]!.files.find((f) => f.path.endsWith('package.json'))!
    const pkg = JSON.parse(pkgFile.content) as Record<string, unknown>

    expect(pkg['name']).toBe('@sample-app/utils')
    expect(pkg['type']).toBe('module')
    expect(pkg['version']).toBe('0.0.0')
    expect(pkg['exports']).toEqual({ '.': './src/index.ts' })
  })

  it('generated tsconfig.json extends ../../tsconfig.base.json', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)
    const tsFile = specs[0]!.files.find((f) => f.path.endsWith('tsconfig.json'))!
    const ts = JSON.parse(tsFile.content) as Record<string, unknown>

    expect(ts['extends']).toBe('../../tsconfig.base.json')
  })

  it('generated index.ts re-exports used symbols only', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)
    const indexFile = specs[0]!.files.find((f) => f.path.endsWith('index.ts'))!

    // All used exports must appear
    for (const name of specs[0]!.usedExports) {
      expect(indexFile.content).toContain(name)
    }
    // Must import from the original source path
    expect(indexFile.content).toMatch(/from ['"].*format/)
  })

  it('computeRewritesForSpec rewrites all 3 importing files', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)
    const spec = specs[0]!
    const importerPaths = getImporters(spec, graph)

    expect(importerPaths.length).toBe(3)

    const rewrites = computeRewritesForSpec(spec, importerPaths)
    expect(rewrites.length).toBe(3)

    for (const rw of rewrites) {
      expect(rw.newContent).toContain("from '@sample-app/utils'")
      expect(rw.newContent).not.toMatch(/from ['"]\.\.\/utils\/format/)
    }
  })

  it('formatDiff produces non-empty output with CREATE and MODIFY sections', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)
    const spec = specs[0]!
    const rewrites = computeRewritesForSpec(spec, getImporters(spec, graph))
    const diff = formatDiff(specs, rewrites, FIXTURE_DIR)

    expect(diff).toContain('NEW PACKAGE')
    expect(diff).toContain('CREATE')
    expect(diff).toContain('IMPORT REWRITES')
    expect(diff).toContain('MODIFY')
  })

  it('countOperations returns correct counts', async () => {
    const graph = await buildGraph(FIXTURE_DIR)
    const result = estimateSavings(graph, FIXTURE_DIR)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, FIXTURE_DIR)
    const spec = specs[0]!
    const rewrites = computeRewritesForSpec(spec, getImporters(spec, graph))
    const ops = countOperations(specs, rewrites)

    expect(ops.newPackages).toBe(1)
    expect(ops.newFiles).toBe(3)   // index.ts + package.json + tsconfig.json
    expect(ops.modifiedFiles).toBe(3) // 3 importers rewritten
  })
})

describe('e2e: updateWorkspaceYaml', () => {
  it('creates a new pnpm-workspace.yaml when none exists', () => {
    mkdirSync(TMP_DIR, { recursive: true })
    const result = updateWorkspaceYaml(TMP_DIR, ['utils'])

    expect(result.changed).toBe(true)
    const content = readFileSync(result.path, 'utf-8')
    expect(content).toContain("packages/utils")
  })

  it('appends to an existing pnpm-workspace.yaml', () => {
    mkdirSync(TMP_DIR, { recursive: true })
    const yamlPath = resolve(TMP_DIR, 'pnpm-workspace.yaml')
    writeFileSync(yamlPath, "packages:\n  - 'packages/existing'\n", 'utf-8')

    const result = updateWorkspaceYaml(TMP_DIR, ['utils'])

    expect(result.changed).toBe(true)
    const content = readFileSync(result.path, 'utf-8')
    expect(content).toContain("packages/existing")
    expect(content).toContain("packages/utils")
  })

  it('does not duplicate a package already covered by packages/*', () => {
    mkdirSync(TMP_DIR, { recursive: true })
    const yamlPath = resolve(TMP_DIR, 'pnpm-workspace.yaml')
    writeFileSync(yamlPath, "packages:\n  - 'packages/*'\n", 'utf-8')

    const result = updateWorkspaceYaml(TMP_DIR, ['utils'])

    expect(result.changed).toBe(false)
  })

  it('does not duplicate an already-listed specific package', () => {
    mkdirSync(TMP_DIR, { recursive: true })
    const yamlPath = resolve(TMP_DIR, 'pnpm-workspace.yaml')
    writeFileSync(yamlPath, "packages:\n  - 'packages/utils'\n", 'utf-8')

    const result = updateWorkspaceYaml(TMP_DIR, ['utils'])

    expect(result.changed).toBe(false)
  })
})

describe('e2e: scaffold --apply writes correct files to disk', () => {
  it('writes package files and rewrites imports in a temp copy of sample-app', async () => {
    // Copy fixture to a temp dir so we can mutate it
    const tmpApp = resolve(TMP_DIR, 'sample-app')
    cpSync(FIXTURE_DIR, tmpApp, { recursive: true })

    const graph = await buildGraph(tmpApp)
    const result = estimateSavings(graph, tmpApp)
    freeEncoder()

    const specs = generatePackageSpecs(result.estimates, graph, tmpApp)
    const spec = specs[0]!

    // Write package files
    for (const file of spec.files) {
      mkdirSync(dirname(file.path), { recursive: true })
      writeFileSync(file.path, file.content, 'utf-8')
    }

    // Write import rewrites
    const rewrites = computeRewritesForSpec(spec, getImporters(spec, graph))
    for (const rw of rewrites) {
      writeFileSync(rw.filePath, rw.newContent, 'utf-8')
    }

    // Update workspace YAML
    updateWorkspaceYaml(tmpApp, [spec.localName])

    // ── Assertions ─────────────────────────────────────────────────────────

    // New package files exist
    expect(existsSync(resolve(tmpApp, 'packages/utils/src/index.ts'))).toBe(true)
    expect(existsSync(resolve(tmpApp, 'packages/utils/package.json'))).toBe(true)
    expect(existsSync(resolve(tmpApp, 'packages/utils/tsconfig.json'))).toBe(true)

    // package.json has correct name
    const pkg = JSON.parse(readFileSync(resolve(tmpApp, 'packages/utils/package.json'), 'utf-8')) as { name: string }
    expect(pkg.name).toBe('@sample-app/utils')

    // pnpm-workspace.yaml was created and contains the new package
    const wsYaml = readFileSync(resolve(tmpApp, 'pnpm-workspace.yaml'), 'utf-8')
    expect(wsYaml).toContain('packages/utils')

    // All 3 importing files now use the package specifier
    for (const rw of rewrites) {
      const content = readFileSync(rw.filePath, 'utf-8')
      expect(content).toContain("from '@sample-app/utils'")
      expect(content).not.toMatch(/from ['"]\.\.\/utils\/format/)
    }

    // index.ts re-exports point back to original source
    const indexContent = readFileSync(resolve(tmpApp, 'packages/utils/src/index.ts'), 'utf-8')
    expect(indexContent).toMatch(/from ['"].*format\.ts['"]/)
  })
})
