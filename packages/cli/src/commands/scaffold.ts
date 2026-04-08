import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve, relative } from 'node:path'
import { buildGraph, freeEncoder } from '@context-pnpm/analyzer'
import { estimateSavings } from '@context-pnpm/estimator'
import { generatePackageSpecs, computeRewritesForSpec, formatDiff, updateWorkspaceYaml } from '@context-pnpm/scaffolder'
import type { PackageSpec } from '@context-pnpm/scaffolder'
import type { ImportGraph } from '@context-pnpm/analyzer'

function getImportersForSpec(spec: PackageSpec, graph: ImportGraph): string[] {
  const node = graph.files.get(spec.sourceFilePath)
  return node ? [...node.importedBy] : []
}

export async function runScaffold(args: string[]): Promise<void> {
  let apply = false
  let topN: number | undefined
  let minSavings: number | undefined
  const positional: string[] = []

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--apply') {
      apply = true
    } else if (arg === '--top') {
      topN = parseInt(args[++i] ?? '0', 10)
    } else if (arg === '--min-savings') {
      minSavings = parseInt(args[++i] ?? '0', 10)
    } else if (arg !== undefined) {
      positional.push(arg)
    }
  }

  const targetArg = positional[0]
  if (!targetArg) {
    console.error('Usage: context-pnpm scaffold <path> [--apply] [--top N] [--min-savings <tokens>]')
    process.exit(1)
  }

  const targetDir = resolve(targetArg)
  console.error(`Analysing ${targetDir} …`)

  try {
    const graph = await buildGraph(targetDir)
    const result = estimateSavings(graph, targetDir)

    let estimates = result.estimates
    if (minSavings !== undefined) {
      estimates = estimates.filter((e) => e.netSavingsPerSession >= minSavings!)
    }
    if (topN !== undefined) {
      estimates = estimates.slice(0, topN)
    }

    if (estimates.length === 0) {
      console.log('No extraction candidates found — nothing to scaffold.')
      return
    }

    console.error(``)
    console.error(`Recommended extractions (sorted by token savings):`)
    console.error(``)
    for (let i = 0; i < estimates.length; i++) {
      const e = estimates[i]!
      const rel = relative(targetDir, e.candidate.filePath)
      console.error(`  ${i + 1}. ${rel}  →  ${e.packageName}   saves ${e.netSavingsPerSession.toLocaleString()} tkn/session`)
    }
    const totalSavings = estimates.reduce((n, e) => n + e.netSavingsPerSession, 0)
    console.error(``)
    console.error(`Total: ${totalSavings.toLocaleString()} tokens/session saved across ${estimates.length} package(s).`)
    console.error(``)

    const specs = generatePackageSpecs(estimates, graph, targetDir)

    // Compute import rewrites for each spec
    const allRewrites = specs.flatMap((spec: PackageSpec) => {
      const importerFilePaths = getImportersForSpec(spec, graph)
      return computeRewritesForSpec(spec, importerFilePaths)
    })

    // Deduplicate rewrites: if multiple specs touch the same file, the last rewrite wins
    // (but computeRewritesForSpec is called per-spec, so we need to merge multi-spec rewrites)
    const rewriteMap = new Map<string, { originalContent: string; newContent: string }>()
    for (const rw of allRewrites) {
      const existing = rewriteMap.get(rw.filePath)
      if (existing) {
        // Apply on top of previous rewrite's newContent
        rewriteMap.set(rw.filePath, { originalContent: existing.originalContent, newContent: rw.newContent })
      } else {
        rewriteMap.set(rw.filePath, { originalContent: rw.originalContent, newContent: rw.newContent })
      }
    }
    const rewrites = [...rewriteMap.entries()].map(([filePath, { originalContent, newContent }]) => ({
      filePath,
      originalContent,
      newContent,
    }))

    const diff = formatDiff(specs, rewrites, targetDir)
    console.log(diff)

    if (!apply) {
      console.log(`\nRun with --apply to write changes.`)
      return
    }

    // Write new package files
    for (const spec of specs) {
      for (const file of spec.files) {
        mkdirSync(dirname(file.path), { recursive: true })
        writeFileSync(file.path, file.content, 'utf-8')
      }
    }

    // Write rewrites
    for (const rw of rewrites) {
      writeFileSync(rw.filePath, rw.newContent, 'utf-8')
    }

    // Update pnpm-workspace.yaml
    const localNames = specs.map((s: PackageSpec) => s.localName)
    const ws = updateWorkspaceYaml(targetDir, localNames)
    if (ws.changed) {
      console.error(`Updated pnpm-workspace.yaml → added ${localNames.join(', ')}`)
    }

    const totalNewFiles = specs.reduce((n: number, s: PackageSpec) => n + s.files.length, 0)
    console.error(`\nApplied: ${totalNewFiles} new files, ${rewrites.length} import rewrite(s).`)
    console.error(`Run 'pnpm install' in the target project to register the new packages.`)
  } finally {
    freeEncoder()
  }
}
