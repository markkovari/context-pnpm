import { buildGraph, freeEncoder } from '@context-pnpm/analyzer'
import { estimateSavings } from '@context-pnpm/estimator'
import { resolve, relative } from 'node:path'

const COL = { file: 38, pkg: 28, saves: 15, breakeven: 11 }

function pad(s: string, w: number): string {
  return s.length >= w ? s.slice(0, w - 1) + '…' : s.padEnd(w)
}
function padL(s: string, w: number): string {
  return s.padStart(w)
}

export async function runEstimate(args: string[]): Promise<void> {
  const targetArg = args[0]
  if (!targetArg) {
    console.error('Usage: context-pnpm estimate <path>')
    process.exit(1)
  }

  const targetDir = resolve(targetArg)
  console.error(`Estimating savings for ${targetDir} …`)

  try {
    const graph = await buildGraph(targetDir)
    const result = estimateSavings(graph, targetDir)

    if (result.estimates.length === 0) {
      console.log('No extraction candidates found — project is already well-structured.')
      return
    }

    const header = [
      pad('Candidate', COL.file),
      pad('Package Name', COL.pkg),
      padL('Saves/session', COL.saves),
      padL('Break-even', COL.breakeven),
    ].join('  ')
    const separator = '-'.repeat(header.length)

    console.log(header)
    console.log(separator)

    for (const e of result.estimates) {
      const rel = relative(targetDir, e.candidate.filePath)
      console.log([
        pad(rel, COL.file),
        pad(e.packageName, COL.pkg),
        padL(`-${e.netSavingsPerSession.toLocaleString()} tkn`, COL.saves),
        padL('1 session', COL.breakeven),
      ].join('  '))
    }

    console.log()
    console.log(`Total potential savings: ${result.totalSavingsPerSession.toLocaleString()} tokens/session`)
    console.log(
      `  (~$${result.estimatedCostSavingsUsd.toFixed(4)}/session at $3/Mtok — Claude Sonnet input pricing)`
    )
    console.log()
    console.log(`Run 'scaffold' to generate the workspace packages.`)
  } finally {
    freeEncoder()
  }
}
