import { describe, it, expect, afterAll } from 'vitest'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseFile } from './ast.ts'
import { buildGraph, rankCandidates } from './graph.ts'
import { countTokens, freeEncoder } from './tokens.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const fixtureDir = resolve(__dirname, 'fixtures/simple')

afterAll(() => {
  freeEncoder()
})

describe('parseFile', () => {
  it('extracts imports from app.ts', () => {
    const result = parseFile(resolve(fixtureDir, 'app.ts'))
    expect(result.imports).toHaveLength(1)
    expect(result.imports[0]?.toSource).toBe('./utils.ts')
    expect(result.imports[0]?.namedBindings).toContain('formatDate')
  })

  it('extracts exports from utils.ts', () => {
    const result = parseFile(resolve(fixtureDir, 'utils.ts'))
    const names = result.exports.map((e) => e.name)
    expect(names).toContain('formatDate')
    expect(names).toContain('parseDate')
    expect(names).toContain('formatTime')
    expect(names).not.toContain('pad') // internal, not exported
  })
})

describe('buildGraph', () => {
  it('builds correct import graph for fixture', async () => {
    const graph = await buildGraph(fixtureDir)

    const utilsPath = resolve(fixtureDir, 'utils.ts')
    const appPath = resolve(fixtureDir, 'app.ts')
    const serverPath = resolve(fixtureDir, 'server.ts')

    expect(graph.files.has(utilsPath)).toBe(true)
    expect(graph.files.has(appPath)).toBe(true)
    expect(graph.files.has(serverPath)).toBe(true)

    const utilsNode = graph.files.get(utilsPath)!
    expect(utilsNode.importedBy).toContain(appPath)
    expect(utilsNode.importedBy).toContain(serverPath)
    expect(utilsNode.importedBy).toHaveLength(2)
  })

  it('utils.ts has higher score than app.ts', async () => {
    const graph = await buildGraph(fixtureDir)
    const candidates = rankCandidates(graph)

    const utils = candidates.find((c) => c.filePath.endsWith('utils.ts'))!
    const app = candidates.find((c) => c.filePath.endsWith('app.ts'))!

    expect(utils.importerCount).toBe(2)
    expect(app.importerCount).toBe(0)
    expect(utils.score).toBeGreaterThan(app.score)
  })

  it('correctly evaluates shouldExtract based on score vs overhead', async () => {
    const graph = await buildGraph(fixtureDir)
    const candidates = rankCandidates(graph)
    const utils = candidates.find((c) => c.filePath.endsWith('utils.ts'))!
    // score = (tokenCount - surfaceTokenCount) * importerCount
    // shouldExtract = score > PACKAGE_OVERHEAD_TOKENS (60)
    const expectedShouldExtract = utils.score > 60
    expect(utils.shouldExtract).toBe(expectedShouldExtract)
  })
})

describe('countTokens', () => {
  it('returns a positive number for non-empty source', () => {
    const n = countTokens('export function hello() { return 42 }')
    expect(n).toBeGreaterThan(0)
  })

  it('returns 0 for empty string', () => {
    expect(countTokens('')).toBe(0)
  })
})
