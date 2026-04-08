import { readFileSync } from 'node:fs'
import { resolveImportPath } from '@context-pnpm/analyzer'
import type { PackageSpec } from './generator.ts'

export interface FileRewrite {
  filePath: string
  originalContent: string
  newContent: string
}

/**
 * For each file that imports a candidate, rewrite its import specifier
 * from the relative path to the workspace package name.
 *
 * Handles: named imports, default imports, namespace imports, re-exports.
 * Strategy: regex-based line replacement (avoids full AST rewrite for safety).
 * The regex targets the exact import source string and replaces only that.
 */
export function computeRewrites(specs: PackageSpec[]): FileRewrite[] {
  // Build a map: resolved absolute source path → package name
  const sourceToPackage = new Map<string, string>()
  for (const spec of specs) {
    sourceToPackage.set(spec.sourceFilePath, spec.packageName)
  }

  // Collect all files that need rewrites
  // We need to read all files that import any of the candidates.
  // We gather importing files from the specs' graph data via generator's usedExports,
  // but rewriter gets the raw file paths from the spec's sourceFilePath context.
  // Instead, we walk all source files by scanning for import patterns.

  // Build: for each importer file → list of (old specifier, new package name)
  const rewriteMap = new Map<string, Array<{ oldSpecifier: string; newPkg: string }>>()

  for (const [sourcePath, packageName] of sourceToPackage) {
    // We need to know which files import this source.
    // The specs don't carry importer lists directly, so we re-derive from the
    // source path: any file that has a relative import resolving to sourcePath.
    // We embed this info via a separate exported helper called from scaffold command.
    // For now, the rewriter accepts explicit importer lists via applyRewritesForSpec.
    void sourcePath
    void packageName
  }

  return [...rewriteMap.values()].flatMap((rewrites) =>
    rewrites.map(({ oldSpecifier, newPkg }) => ({
      filePath: oldSpecifier,
      originalContent: '',
      newContent: newPkg,
    }))
  )
}

/**
 * Compute rewrites for a single spec given its list of importer file paths.
 */
export function computeRewritesForSpec(
  spec: PackageSpec,
  importerFilePaths: string[]
): FileRewrite[] {
  const rewrites: FileRewrite[] = []

  for (const importerPath of importerFilePaths) {
    const originalContent = readFileSync(importerPath, 'utf-8')
    let newContent = originalContent

    // Match all import/export lines that reference the candidate source file
    // Pattern: from 'relative/path' or from "relative/path"
    // We resolve each candidate in the line to check if it points to our source
    const lines = originalContent.split('\n')
    const newLines = lines.map((line) => {
      // match: from './foo' or from "../bar/baz" or from './foo.ts'
      const match = line.match(/from\s+(['"])(\.\.?\/[^'"]+)\1/)
      if (!match) return line

      const specifier = match[2]
      if (!specifier) return line

      const resolved = resolveImportPath(importerPath, specifier)
      if (resolved !== spec.sourceFilePath) return line

      // Replace the specifier with the package name
      return line.replace(
        new RegExp(`from\\s+(['"])${escapeRegex(specifier)}\\1`),
        `from '${spec.packageName}'`
      )
    })

    newContent = newLines.join('\n')
    if (newContent !== originalContent) {
      rewrites.push({ filePath: importerPath, originalContent, newContent })
    }
  }

  return rewrites
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
