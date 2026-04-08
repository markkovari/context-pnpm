import { get_encoding } from 'tiktoken'
import { readFileSync } from 'node:fs'
import type { ExportedSymbol } from './ast.ts'

let enc: ReturnType<typeof get_encoding> | null = null

function getEncoder(): ReturnType<typeof get_encoding> {
  if (!enc) {
    enc = get_encoding('cl100k_base')
  }
  return enc
}

export function countTokens(source: string): number {
  return getEncoder().encode(source).length
}

export function countFileTokens(filePath: string): number {
  const source = readFileSync(filePath, 'utf-8')
  return countTokens(source)
}

/**
 * Count tokens for only the lines that contain exported declarations.
 * This is the "surface" — the minimum a consumer needs to understand the API.
 */
export function countSurfaceTokens(
  filePath: string,
  exports: ExportedSymbol[]
): number {
  if (exports.length === 0) return 0

  const lines = readFileSync(filePath, 'utf-8').split('\n')
  const surfaceLines = new Set<number>()

  for (const sym of exports) {
    for (let i = sym.startLine - 1; i < sym.endLine; i++) {
      surfaceLines.add(i)
    }
  }

  const surfaceSource = [...surfaceLines]
    .sort((a, b) => a - b)
    .map((i) => lines[i] ?? '')
    .join('\n')

  return countTokens(surfaceSource)
}

export function freeEncoder(): void {
  if (enc) {
    enc.free()
    enc = null
  }
}
