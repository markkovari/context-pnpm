#!/usr/bin/env node
import { runAnalyze } from './commands/analyze.ts'
import { runEstimate } from './commands/estimate.ts'
import { runScaffold } from './commands/scaffold.ts'
import { runVerify } from './commands/verify.ts'
import { runRebalance } from './commands/rebalance.ts'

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
  case 'verify':
    runVerify(rest)
    break
  case 'rebalance':
    await runRebalance(rest)
    break
  default:
    console.error(`Unknown command: ${command ?? '(none)'}`)
    console.error('')
    console.error('Commands:')
    console.error('  analyze  <path>               Analyse a TypeScript project for extraction candidates')
    console.error('  estimate <path>               Estimate token savings per Claude session')
    console.error('  scaffold <path> [--apply]     Scaffold workspace packages (dry-run by default)')
    console.error('  verify   <path> [--test]      Verify scaffolded project (pnpm install + tsc)')
    console.error('  rebalance <path> [--apply]    Analyse for rebalancing opportunities; --apply runs EXTRACTs')
    process.exit(1)
}
