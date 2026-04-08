import { readFileSync } from 'node:fs'
import { resolve, relative, basename } from 'node:path'
import type { ImportGraph, ExtractionCandidate } from '@context-pnpm/analyzer'
import { savings, shouldExtract, PACKAGE_OVERHEAD_TOKENS } from './decisions.ts'

export interface PackageEstimate {
  candidate: ExtractionCandidate
  packageName: string
  /** tokens saved per Claude session */
  savingsPerSession: number
  /** net savings after package overhead */
  netSavingsPerSession: number
  /** sessions until extraction has paid for itself (always 1 since overhead is per-session) */
  breakEvenSessions: 1
}

export interface EstimationResult {
  estimates: PackageEstimate[]
  totalSavingsPerSession: number
  /** approximate $ per session at Claude Sonnet pricing ($3/Mtok input) */
  estimatedCostSavingsUsd: number
  projectScope: string
}

/**
 * Derive the pnpm scope from a project's root package.json name field.
 *
 * Rules (ADR-005):
 *   "my-app"         → "@my-app"
 *   "@acme/platform" → "@acme"   (keep org, drop package segment)
 */
export function deriveScope(rootDir: string): string {
  try {
    const pkgPath = resolve(rootDir, 'package.json')
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { name?: string }
    const name = pkg.name ?? 'workspace'

    if (name.startsWith('@')) {
      // scoped: "@acme/platform" → "@acme"
      const org = name.split('/')[0]
      return org ?? '@workspace'
    }
    // unscoped: "my-app" → "@my-app"
    return `@${name}`
  } catch {
    return '@workspace'
  }
}

/**
 * Derive the package name for an extracted file.
 *
 * The package name = scope + top-level lib directory name.
 * Files within the same top-level directory are grouped into one package.
 *
 * Examples (scope = "@my-app"):
 *   src/utils/date.ts       → "@my-app/utils"
 *   src/libs/auth/token.ts  → "@my-app/auth"
 *   src/api/client.ts       → "@my-app/api"
 *
 * The "top-level lib dir" is determined by:
 * 1. Walk up from filePath toward rootDir
 * 2. Take the directory segment immediately below rootDir (or common src/ prefix)
 */
export function derivePackageName(
  filePath: string,
  rootDir: string,
  scope: string
): string {
  const rel = relative(rootDir, filePath)
  const parts = rel.split('/')

  // strip leading "src/" if present so "src/utils/date.ts" → "utils"
  const stripped = parts[0] === 'src' ? parts.slice(1) : parts

  // top-level segment (directory name or filename without extension)
  const topSegment = stripped.length > 1
    ? (stripped[0] ?? basename(filePath, '.ts'))
    : basename(filePath, '.ts').replace(/\.(tsx|js|jsx)$/, '')

  return `${scope}/${topSegment}`
}

export function estimateSavings(
  graph: ImportGraph,
  rootDir: string
): EstimationResult {
  const scope = deriveScope(rootDir)

  const candidates = [...graph.files.values()]
    .map((node) => {
      const s = savings(node.tokenCount, node.surfaceTokenCount, node.importedBy.length)
      const extract = shouldExtract(node.tokenCount, node.surfaceTokenCount, node.importedBy.length)
      return {
        filePath: node.filePath,
        tokenCount: node.tokenCount,
        surfaceTokenCount: node.surfaceTokenCount,
        importerCount: node.importedBy.length,
        score: s,
        shouldExtract: extract,
      } satisfies ExtractionCandidate
    })
    .filter((c) => c.shouldExtract)
    .sort((a, b) => b.score - a.score)

  const estimates: PackageEstimate[] = candidates.map((candidate) => {
    const packageName = derivePackageName(candidate.filePath, rootDir, scope)
    const savingsPerSession = candidate.score
    const netSavingsPerSession = savingsPerSession - PACKAGE_OVERHEAD_TOKENS

    return {
      candidate,
      packageName,
      savingsPerSession,
      netSavingsPerSession,
      breakEvenSessions: 1,
    }
  })

  const totalSavingsPerSession = estimates.reduce(
    (sum, e) => sum + e.netSavingsPerSession,
    0
  )

  // Claude Sonnet input pricing: $3 per 1M tokens
  const estimatedCostSavingsUsd = (totalSavingsPerSession / 1_000_000) * 3

  return {
    estimates,
    totalSavingsPerSession,
    estimatedCostSavingsUsd,
    projectScope: scope,
  }
}
