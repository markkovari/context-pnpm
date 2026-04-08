import { buildGraph, rankCandidates, freeEncoder } from '@context-pnpm/analyzer'
import { resolve } from 'node:path'
import { formatTable } from '../format.ts'

export async function runAnalyze(args: string[]): Promise<void> {
  const targetArg = args[0]
  if (!targetArg) {
    console.error('Usage: context-pnpm analyze <path>')
    process.exit(1)
  }

  const targetDir = resolve(targetArg)
  console.error(`Analysing ${targetDir} …`)

  try {
    const graph = await buildGraph(targetDir)
    const candidates = rankCandidates(graph)

    if (candidates.length === 0) {
      console.log('No TypeScript files found.')
      return
    }

    console.log(formatTable(candidates, targetDir))
  } finally {
    freeEncoder()
  }
}
