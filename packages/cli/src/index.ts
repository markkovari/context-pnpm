#!/usr/bin/env node
import { runAnalyze } from './commands/analyze.ts'
import { runEstimate } from './commands/estimate.ts'
import { runScaffold } from './commands/scaffold.ts'

const [, , command, ...rest] = process.argv

switch (command) {
  case 'analyze':
    await runAnalyze(rest)
    break
  case 'estimate':
    await runEstimate(rest)
    break
  case 'scaffold':
    await runScaffold(rest)
    break
  default:
    console.error(`Unknown command: ${command ?? '(none)'}`)
    console.error('')
    console.error('Commands:')
    console.error('  analyze  <path>               Analyse a TypeScript project for extraction candidates')
    console.error('  estimate <path>               Estimate token savings per Claude session')
    console.error('  scaffold <path> [--apply]     Scaffold workspace packages (dry-run by default)')
    process.exit(1)
}
