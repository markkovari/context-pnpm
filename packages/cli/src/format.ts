import type { ExtractionCandidate } from '@context-pnpm/analyzer'
import { relative } from 'node:path'

const COL_WIDTHS = {
  file: 40,
  tokens: 8,
  importers: 10,
  surface: 8,
  score: 8,
  extract: 9,
}

function pad(s: string, width: number): string {
  return s.length >= width ? s.slice(0, width - 1) + '…' : s.padEnd(width)
}

function padLeft(s: string, width: number): string {
  return s.padStart(width)
}

export function formatTable(
  candidates: ExtractionCandidate[],
  rootDir: string
): string {
  const header = [
    pad('File', COL_WIDTHS.file),
    padLeft('Tokens', COL_WIDTHS.tokens),
    padLeft('Importers', COL_WIDTHS.importers),
    padLeft('Surface', COL_WIDTHS.surface),
    padLeft('Score', COL_WIDTHS.score),
    pad('Extract?', COL_WIDTHS.extract),
  ].join('  ')

  const separator = '-'.repeat(header.length)

  const rows = candidates.map((c) => {
    const rel = relative(rootDir, c.filePath)
    const extractLabel = c.shouldExtract ? 'YES' : 'no'
    return [
      pad(rel, COL_WIDTHS.file),
      padLeft(String(c.tokenCount), COL_WIDTHS.tokens),
      padLeft(String(c.importerCount), COL_WIDTHS.importers),
      padLeft(String(c.surfaceTokenCount), COL_WIDTHS.surface),
      padLeft(String(c.score), COL_WIDTHS.score),
      extractLabel,
    ].join('  ')
  })

  const worthExtracting = candidates.filter((c) => c.shouldExtract).length
  const total = candidates.length
  const summary = [
    '',
    `Total: ${total} file${total !== 1 ? 's' : ''} analysed. ` +
      `${worthExtracting} worth extracting. ` +
      `${total - worthExtracting} not worth extracting.`,
    `Run 'estimate' for savings projections, 'scaffold' to generate packages.`,
  ].join('\n')

  return [header, separator, ...rows, summary].join('\n')
}
