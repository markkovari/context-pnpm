import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Update (or create) a pnpm-workspace.yaml in targetDir to include
 * the given package directories under the `packages:` list.
 *
 * Strategy: we parse just enough to splice in new glob entries without
 * touching anything else in the file (preserves comments, ordering, etc.).
 * New entries are only added if they are not already present.
 */
export function updateWorkspaceYaml(
  targetDir: string,
  packageLocalNames: string[]
): { path: string; changed: boolean } {
  const yamlPath = resolve(targetDir, 'pnpm-workspace.yaml')

  let original = ''
  if (existsSync(yamlPath)) {
    original = readFileSync(yamlPath, 'utf-8')
  }

  let content = original

  // Ensure `packages:` section exists
  if (!content.includes('packages:')) {
    content = content.length > 0 ? `${content.trimEnd()}\npackages:\n` : 'packages:\n'
  }

  const newEntries: string[] = []
  for (const name of packageLocalNames) {
    const glob = `packages/${name}`
    // Check if already present (with or without quotes, trailing slash, *)
    const alreadyCovered =
      content.includes(`'${glob}`) ||
      content.includes(`"${glob}`) ||
      content.includes(`  - ${glob}`) ||
      content.includes(`- ${glob}`) ||
      content.includes(`'packages/*'`) ||
      content.includes(`"packages/*"`) ||
      content.includes(`  - packages/*`) ||
      content.includes(`- packages/*`)

    if (!alreadyCovered) {
      newEntries.push(`  - '${glob}'`)
    }
  }

  if (newEntries.length === 0) {
    return { path: yamlPath, changed: false }
  }

  // Append new entries after the `packages:` line (or at end of that block)
  content = content.replace(/^(packages:\s*\n)/m, `$1${newEntries.join('\n')}\n`)

  writeFileSync(yamlPath, content, 'utf-8')
  return { path: yamlPath, changed: true }
}
