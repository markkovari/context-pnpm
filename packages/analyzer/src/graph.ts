import { glob } from 'glob'
import { resolve } from 'node:path'
import { parseFile, resolveImportPath, type ImportEdge, type ExportedSymbol } from './ast.ts'
import { countFileTokens, countSurfaceTokens } from './tokens.ts'

export interface FileNode {
  filePath: string
  tokenCount: number
  surfaceTokenCount: number
  exportedSymbols: ExportedSymbol[]
  /** files that import this file */
  importedBy: string[]
  /** files this file imports (resolved absolute paths, external packages excluded) */
  imports: string[]
}

export interface ImportGraph {
  files: Map<string, FileNode>
  /** raw edges before resolution, useful for debugging */
  rawEdges: ImportEdge[]
}

export async function buildGraph(rootDir: string): Promise<ImportGraph> {
  const absoluteRoot = resolve(rootDir)

  const filePaths = await glob('**/*.{ts,tsx,js,jsx,mjs,cjs}', {
    cwd: absoluteRoot,
    ignore: [
      '**/node_modules/**',
      '**/dist/**',
      '**/*.d.ts',
      '**/*.test.ts',
      '**/*.test.tsx',
      '**/*.spec.ts',
      '**/*.spec.tsx',
      '**/*.test.js',
      '**/*.test.jsx',
      '**/*.spec.js',
      '**/*.spec.jsx',
      '**/*.min.js',
      '**/*.bundle.js',
    ],
    absolute: true,
  })

  const files = new Map<string, FileNode>()
  const rawEdges: ImportEdge[] = []

  // First pass: parse all files, collect exports and raw imports
  for (const filePath of filePaths) {
    let parsed
    try {
      parsed = parseFile(filePath)
    } catch {
      // skip unparseable files (e.g. syntax errors in target project)
      continue
    }

    const tokenCount = countFileTokens(filePath)
    const surfaceTokenCount = countSurfaceTokens(filePath, parsed.exports)

    files.set(filePath, {
      filePath,
      tokenCount,
      surfaceTokenCount,
      exportedSymbols: parsed.exports,
      importedBy: [],
      imports: [],
    })

    rawEdges.push(...parsed.imports)
  }

  // Second pass: resolve import specifiers to absolute paths and build edges
  for (const edge of rawEdges) {
    const resolved = resolveImportPath(edge.fromFile, edge.toSource)
    if (!resolved) continue // external package or unresolvable

    const fromNode = files.get(edge.fromFile)
    const toNode = files.get(resolved)

    if (!fromNode || !toNode) continue

    if (!fromNode.imports.includes(resolved)) {
      fromNode.imports.push(resolved)
    }
    if (!toNode.importedBy.includes(edge.fromFile)) {
      toNode.importedBy.push(edge.fromFile)
    }
  }

  return { files, rawEdges }
}

export interface ExtractionCandidate {
  filePath: string
  tokenCount: number
  surfaceTokenCount: number
  importerCount: number
  score: number
  shouldExtract: boolean
}

export const PACKAGE_OVERHEAD_TOKENS = 60

export function rankCandidates(graph: ImportGraph): ExtractionCandidate[] {
  const candidates: ExtractionCandidate[] = []

  for (const node of graph.files.values()) {
    const importerCount = node.importedBy.length
    const hiddenTokens = node.tokenCount - node.surfaceTokenCount
    const score = hiddenTokens * importerCount
    const shouldExtract = score > PACKAGE_OVERHEAD_TOKENS

    candidates.push({
      filePath: node.filePath,
      tokenCount: node.tokenCount,
      surfaceTokenCount: node.surfaceTokenCount,
      importerCount,
      score,
      shouldExtract,
    })
  }

  return candidates.sort((a, b) => b.score - a.score)
}
