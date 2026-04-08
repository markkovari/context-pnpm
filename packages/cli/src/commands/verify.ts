import { spawnSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'

export function runVerify(args: string[]): void {
  let runTests = false
  const positional: string[] = []

  for (const arg of args) {
    if (arg === '--test') {
      runTests = true
    } else {
      positional.push(arg)
    }
  }

  const targetArg = positional[0]
  if (!targetArg) {
    console.error('Usage: context-pnpm verify <path> [--test]')
    process.exit(1)
  }

  const targetDir = resolve(targetArg)
  let failed = false

  // Step 1: pnpm install
  console.error('Running pnpm install …')
  const installResult = spawnSync('pnpm', ['install'], {
    cwd: targetDir,
    stdio: 'inherit',
    shell: false,
  })
  if (installResult.status !== 0) {
    console.error('✘ pnpm install failed.')
    failed = true
  } else {
    console.error('✔ pnpm install succeeded.')
  }

  // Step 2: tsc --noEmit
  console.error('Running tsc --noEmit …')
  const tscResult = spawnSync('pnpm', ['exec', 'tsc', '--noEmit'], {
    cwd: targetDir,
    stdio: 'inherit',
    shell: false,
  })
  if (tscResult.status !== 0) {
    console.error('✘ TypeScript type-check failed.')
    failed = true
  } else {
    console.error('✔ TypeScript type-check passed.')
  }

  // Step 3 (optional): run test script if present
  if (runTests) {
    const pkgPath = join(targetDir, 'package.json')
    if (existsSync(pkgPath)) {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as {
        scripts?: Record<string, string>
      }
      if (pkg.scripts?.['test']) {
        console.error('Running tests …')
        const testResult = spawnSync('pnpm', ['test'], {
          cwd: targetDir,
          stdio: 'inherit',
          shell: false,
        })
        if (testResult.status !== 0) {
          console.error('✘ Tests failed.')
          failed = true
        } else {
          console.error('✔ Tests passed.')
        }
      } else {
        console.error('No test script found in package.json — skipping.')
      }
    }
  }

  if (failed) {
    console.error('\nVerification FAILED — fix the errors above before committing.')
    process.exit(1)
  } else {
    console.error('\nVerification passed — everything looks good.')
  }
}
