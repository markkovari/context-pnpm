#!/usr/bin/env node
import { runAnalyze } from './commands/analyze.ts'

const [, , command, ...rest] = process.argv

switch (command) {
  case 'analyze':
    await runAnalyze(rest)
    break
  default:
    console.error(`Unknown command: ${command ?? '(none)'}`)
    console.error('')
    console.error('Commands:')
    console.error('  analyze <path>   Analyse a TypeScript project for extraction candidates')
    process.exit(1)
}
