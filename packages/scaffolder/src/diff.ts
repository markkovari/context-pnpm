import { relative } from 'node:path'
import type { PackageSpec, GeneratedFile } from './generator.ts'
import type { FileRewrite } from './rewriter.ts'

/**
 * Produce a human-readable unified-style diff summary.
 * Not a real patch format — formatted for terminal readability.
 * (A real patch would require diffing line-by-line which adds complexity
 * for new files that have no prior content.)
 */
export function formatDiff(
  specs: PackageSpec[],
  rewrites: FileRewrite[],
  rootDir: string
): string {
  const lines: string[] = []

  // New package files
  for (const spec of specs) {
    lines.push(`\n+++ NEW PACKAGE: ${spec.packageName}`)
    lines.push(`    Source: ${relative(rootDir, spec.sourceFilePath)}`)
    lines.push(`    Exports: ${spec.usedExports.join(', ') || '(all)'}`)
    if (spec.workspaceDeps.length > 0) {
      lines.push(`    Depends on: ${spec.workspaceDeps.join(', ')}`)
    }
    lines.push('')

    for (const file of spec.files) {
      lines.push(`  CREATE  ${relative(rootDir, file.path)}`)
      // indent the content for readability
      for (const line of file.content.split('\n')) {
        if (line.trim()) lines.push(`  │  ${line}`)
      }
      lines.push('')
    }
  }

  // Import rewrites
  if (rewrites.length > 0) {
    lines.push(`\n+++ IMPORT REWRITES (${rewrites.length} file${rewrites.length !== 1 ? 's' : ''})`)
    lines.push('')

    for (const rewrite of rewrites) {
      lines.push(`  MODIFY  ${relative(rootDir, rewrite.filePath)}`)
      const oldLines = rewrite.originalContent.split('\n')
      const newLines = rewrite.newContent.split('\n')

      for (let i = 0; i < Math.max(oldLines.length, newLines.length); i++) {
        const oldLine = oldLines[i]
        const newLine = newLines[i]
        if (oldLine !== newLine) {
          if (oldLine !== undefined) lines.push(`  - ${oldLine}`)
          if (newLine !== undefined) lines.push(`  + ${newLine}`)
        }
      }
      lines.push('')
    }
  }

  const totalNewFiles = specs.reduce((n, s) => n + s.files.length, 0)
  lines.push(`Summary: ${specs.length} package(s) created (${totalNewFiles} files), ${rewrites.length} import rewrite(s).`)
  lines.push(`Run with --apply to write changes.`)

  return lines.join('\n')
}

/**
 * Count total file operations in a scaffold plan.
 */
export function countOperations(specs: PackageSpec[], rewrites: FileRewrite[]): {
  newFiles: number
  modifiedFiles: number
  newPackages: number
} {
  return {
    newFiles: specs.reduce((n, s) => n + s.files.length, 0),
    modifiedFiles: rewrites.length,
    newPackages: specs.length,
  }
}

export type { GeneratedFile }
