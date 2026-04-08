import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve, relative } from 'node:path'
import { buildGraph, freeEncoder } from '@context-pnpm/analyzer'
import { estimateSavings } from '@context-pnpm/estimator'
import { generatePackageSpecs, computeRewritesForSpec, updateWorkspaceYaml } from '@context-pnpm/scaffolder'
import type { PackageSpec } from '@context-pnpm/scaffolder'
import {
  shouldInline,
  shouldMerge,
  shouldSplit,
  savings,
  PACKAGE_OVERHEAD_TOKENS,
} from '@context-pnpm/estimator/decisions'
import type { FileNode, ImportGraph } from '@context-pnpm/analyzer'

interface RebalanceAction {
  type: 'INLINE' | 'MERGE' | 'SPLIT' | 'EXTRACT'
  label: string
  tokenImpact: number // negative = saves tokens
}

function computeIntersectionSize(
  pathA: string,
  pathB: string,
  graph: ImportGraph
): number {
  const nodeA = graph.files.get(pathA)
  const nodeB = graph.files.get(pathB)
  if (!nodeA || !nodeB) return 0
  const setA = new Set(nodeA.importedBy)
  return nodeB.importedBy.filter((p) => setA.has(p)).length
}

function mergeSurfaceTokens(nodeA: FileNode, nodeB: FileNode): number {
  // Conservative estimate: merged surface ≈ sum of surfaces (union of exports)
  return nodeA.surfaceTokenCount + nodeB.surfaceTokenCount
}

export async function runRebalance(args: string[]): Promise<void> {
  let apply = false
  const positional: string[] = []
  for (const arg of args) {
    if (arg === '--apply') apply = true
    else if (!arg.startsWith('--')) positional.push(arg)
  }

  const targetArg = positional[0]
  if (!targetArg) {
    console.error('Usage: context-pnpm rebalance <path> [--apply]')
    process.exit(1)
  }

  const targetDir = resolve(targetArg)
  console.error(`Analysing ${targetDir} for rebalancing opportunities …`)

  try {
    const graph = await buildGraph(targetDir)
    const result = estimateSavings(graph, targetDir)
    const actions: RebalanceAction[] = []

    // ── INLINE: previously worth extracting, no longer is ──────────────────
    // We evaluate every file in the graph (not just current estimates).
    // If a file has importedBy but its savings ≤ PACKAGE_OVERHEAD, it should
    // be inlined (or never extracted — either way, flag it).
    for (const node of graph.files.values()) {
      if (node.importedBy.length === 0) continue
      if (shouldInline(node.tokenCount, node.surfaceTokenCount, node.importedBy.length)) {
        // Only flag if it was in the estimate set (i.e. previously recommended)
        const wasRecommended = result.estimates.some(
          (e) => e.candidate.filePath === node.filePath
        )
        if (!wasRecommended) {
          const impact =
            savings(node.tokenCount, node.surfaceTokenCount, node.importedBy.length) -
            PACKAGE_OVERHEAD_TOKENS // positive = overhead > savings (net loss)
          const rel = relative(targetDir, node.filePath)
          actions.push({
            type: 'INLINE',
            label: rel,
            tokenImpact: impact, // positive means inlining saves overhead
          })
        }
      }
    }

    // ── MERGE: pairs of extract candidates that are better together ─────────
    const candidates = result.estimates.map((e) => e.candidate)
    const mergeActions: RebalanceAction[] = []

    for (let i = 0; i < candidates.length; i++) {
      for (let j = i + 1; j < candidates.length; j++) {
        const a = candidates[i]!
        const b = candidates[j]!
        const nodeA = graph.files.get(a.filePath)
        const nodeB = graph.files.get(b.filePath)
        if (!nodeA || !nodeB) continue

        const iIntersection = computeIntersectionSize(a.filePath, b.filePath, graph)
        if (iIntersection === 0) continue

        const sAB = mergeSurfaceTokens(nodeA, nodeB)

        if (
          shouldMerge(
            nodeA.tokenCount, nodeA.surfaceTokenCount, nodeA.importedBy.length,
            nodeB.tokenCount, nodeB.surfaceTokenCount, nodeB.importedBy.length,
            sAB, iIntersection
          )
        ) {
          const eSavingsA = savings(nodeA.tokenCount, nodeA.surfaceTokenCount, nodeA.importedBy.length)
          const eSavingsB = savings(nodeB.tokenCount, nodeB.surfaceTokenCount, nodeB.importedBy.length)
          const mergedSavings = savings(nodeA.tokenCount + nodeB.tokenCount, sAB, iIntersection)
          const impact = -(mergedSavings + PACKAGE_OVERHEAD_TOKENS - eSavingsA - eSavingsB)

          const relA = relative(targetDir, a.filePath)
          const relB = relative(targetDir, b.filePath)

          // Find package names from estimates
          const pkgA = result.estimates.find((e) => e.candidate.filePath === a.filePath)?.packageName ?? relA
          const pkgB = result.estimates.find((e) => e.candidate.filePath === b.filePath)?.packageName ?? relB

          mergeActions.push({
            type: 'MERGE',
            label: `${pkgA} + ${pkgB}`,
            tokenImpact: impact,
          })
        }
      }
    }

    // Sort merges by most beneficial first, deduplicate greedily
    mergeActions.sort((a, b) => a.tokenImpact - b.tokenImpact)
    actions.push(...mergeActions)

    // ── SPLIT: candidates whose exports are used by disjoint importer sets ──
    for (const estimate of result.estimates) {
      const node = graph.files.get(estimate.candidate.filePath)
      if (!node || node.importedBy.length < 2) continue

      // Simple bipartition: first half vs second half of importers
      // (A full optimal split would require testing all 2^n bipartitions)
      const half = Math.floor(node.importedBy.length / 2)
      const iPA = half
      const iPB = node.importedBy.length - half

      // Assume surface splits proportionally
      const sPA = Math.round(node.surfaceTokenCount * (iPA / node.importedBy.length))
      const sPB = node.surfaceTokenCount - sPA
      const tPA = Math.round(node.tokenCount * 0.5)
      const tPB = node.tokenCount - tPA

      const currentSavings = savings(node.tokenCount, node.surfaceTokenCount, node.importedBy.length)

      if (shouldSplit(tPA, sPA, iPA, tPB, sPB, iPB, currentSavings)) {
        const splitSavings = savings(tPA, sPA, iPA) + savings(tPB, sPB, iPB) - PACKAGE_OVERHEAD_TOKENS
        const impact = -(splitSavings - currentSavings)
        actions.push({
          type: 'SPLIT',
          label: `${estimate.packageName} → (split)`,
          tokenImpact: impact,
        })
      }
    }

    // ── EXTRACT: new candidates not yet extracted (all current estimates) ────
    for (const estimate of result.estimates) {
      actions.push({
        type: 'EXTRACT',
        label: `${relative(targetDir, estimate.candidate.filePath)}  →  ${estimate.packageName}`,
        tokenImpact: -estimate.netSavingsPerSession,
      })
    }

    if (actions.length === 0) {
      console.log('No rebalancing opportunities found — workspace is already optimal.')
      return
    }

    // Sort by most impactful (most negative = most savings)
    actions.sort((a, b) => a.tokenImpact - b.tokenImpact)

    const COL = { action: 8, label: 50, impact: 22 }
    const pad = (s: string, w: number) => s.length >= w ? s.slice(0, w - 1) + '…' : s.padEnd(w)
    const padL = (s: string, w: number) => s.padStart(w)

    const header = [pad('Action', COL.action), pad('Package(s)', COL.label), padL('Token impact', COL.impact)].join('  ')
    console.log(header)
    console.log('-'.repeat(header.length))

    for (const action of actions) {
      const impact =
        action.tokenImpact < 0
          ? `${action.tokenImpact.toLocaleString()} tkn/session`
          : `+${action.tokenImpact.toLocaleString()} tkn  (overhead > savings)`
      console.log([
        pad(action.type, COL.action),
        pad(action.label, COL.label),
        padL(impact, COL.impact),
      ].join('  '))
    }

    const netImpact = actions.reduce((n, a) => n + a.tokenImpact, 0)
    console.log()
    console.log(`Net change: ${netImpact.toLocaleString()} tokens/session`)

    const extractActions = actions.filter((a) => a.type === 'EXTRACT')
    if (!apply) {
      console.log()
      if (extractActions.length > 0) {
        console.log(`Run with --apply to execute ${extractActions.length} EXTRACT action(s).`)
      }
      return
    }

    // ── Apply EXTRACT actions ────────────────────────────────────────────────
    if (extractActions.length === 0) {
      console.error('\nNothing to apply (no EXTRACT actions).')
      return
    }

    const specs = generatePackageSpecs(result.estimates, graph, targetDir)

    const allRewrites = specs.flatMap((spec: PackageSpec) => {
      const node = graph.files.get(spec.sourceFilePath)
      const importerFilePaths = node ? [...node.importedBy] : []
      return computeRewritesForSpec(spec, importerFilePaths)
    })

    const rewriteMap = new Map<string, { originalContent: string; newContent: string }>()
    for (const rw of allRewrites) {
      const existing = rewriteMap.get(rw.filePath)
      rewriteMap.set(rw.filePath, {
        originalContent: existing?.originalContent ?? rw.originalContent,
        newContent: rw.newContent,
      })
    }

    for (const spec of specs) {
      for (const file of spec.files) {
        mkdirSync(dirname(file.path), { recursive: true })
        writeFileSync(file.path, file.content, 'utf-8')
      }
    }

    for (const [filePath, { newContent }] of rewriteMap) {
      writeFileSync(filePath, newContent, 'utf-8')
    }

    const localNames = specs.map((s: PackageSpec) => s.localName)
    const ws = updateWorkspaceYaml(targetDir, localNames)
    if (ws.changed) {
      console.error(`Updated pnpm-workspace.yaml → added ${localNames.join(', ')}`)
    }

    const totalNewFiles = specs.reduce((n: number, s: PackageSpec) => n + s.files.length, 0)
    console.error(`\nApplied: ${totalNewFiles} new files, ${rewriteMap.size} import rewrite(s).`)
    console.error(`Run 'pnpm install' in the target project to register the new packages.`)
  } finally {
    freeEncoder()
  }
}
