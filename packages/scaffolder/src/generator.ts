import { readFileSync } from 'node:fs'
import { resolve, relative } from 'node:path'
import type { PackageEstimate } from '@context-pnpm/estimator'
import type { ImportGraph } from '@context-pnpm/analyzer'

export interface GeneratedFile {
  /** absolute path where the file should be written */
  path: string
  content: string
}

export interface PackageSpec {
  packageName: string
  /** short name without scope, e.g. "utils" */
  localName: string
  /** absolute path of the source file being extracted */
  sourceFilePath: string
  /** exported symbols that are actually used externally */
  usedExports: string[]
  /** other workspace packages this package depends on */
  workspaceDeps: string[]
  files: GeneratedFile[]
}

function detectTsVersion(rootDir: string): string {
  try {
    const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf-8')) as {
      devDependencies?: Record<string, string>
      dependencies?: Record<string, string>
    }
    return (
      pkg.devDependencies?.['typescript'] ??
      pkg.dependencies?.['typescript'] ??
      '^5.4.0'
    )
  } catch {
    return '^5.4.0'
  }
}

function usedExportNames(
  candidateFilePath: string,
  graph: ImportGraph
): string[] {
  const node = graph.files.get(candidateFilePath)
  if (!node) return []

  const used = new Set<string>()

  for (const edge of graph.rawEdges) {
    if (!node.importedBy.includes(edge.fromFile)) continue
    for (const name of edge.namedBindings) {
      if (name !== '*') used.add(name)
    }
  }

  // fallback: wildcard or no named info → expose all exports
  if (used.size === 0) {
    return node.exportedSymbols.map((s: { name: string }) => s.name)
  }

  return [...used]
}

function detectWorkspaceDeps(
  candidateFilePath: string,
  allCandidatePaths: Set<string>,
  packageNameMap: Map<string, string>,
  graph: ImportGraph
): string[] {
  const node = graph.files.get(candidateFilePath)
  if (!node) return []

  const deps: string[] = []
  for (const importedPath of node.imports) {
    if (allCandidatePaths.has(importedPath)) {
      const pkgName = packageNameMap.get(importedPath)
      if (pkgName && !deps.includes(pkgName)) deps.push(pkgName)
    }
  }
  return deps
}

function generateIndexTs(
  usedExports: string[],
  sourceFilePath: string,
  packageDir: string
): string {
  const indexDir = resolve(packageDir, 'src')
  const relPath = relative(indexDir, sourceFilePath).replace(/\\/g, '/')
  const normalized = relPath.startsWith('.') ? relPath : `./${relPath}`

  if (usedExports.length === 0) {
    return `export * from '${normalized}'\n`
  }

  const names = usedExports.join(', ')
  return `export { ${names} } from '${normalized}'\n`
}

function generatePackageJson(
  packageName: string,
  workspaceDeps: string[],
  tsVersion: string
): string {
  const deps: Record<string, string> = {}
  for (const dep of workspaceDeps) {
    deps[dep] = 'workspace:*'
  }

  const pkg = {
    name: packageName,
    version: '0.0.0',
    private: true,
    type: 'module',
    exports: {
      '.': './src/index.ts',
    },
    ...(Object.keys(deps).length > 0 ? { dependencies: deps } : {}),
    devDependencies: {
      typescript: tsVersion,
    },
  }

  return JSON.stringify(pkg, null, 2) + '\n'
}

function generateTsconfig(): string {
  return JSON.stringify(
    {
      extends: '../../tsconfig.base.json',
      compilerOptions: {
        rootDir: 'src',
        outDir: 'dist',
        types: ['node'],
      },
      include: ['src'],
    },
    null,
    2
  ) + '\n'
}

function topoSort(specs: PackageSpec[]): PackageSpec[] {
  const nameToSpec = new Map(specs.map((s) => [s.packageName, s]))
  const visited = new Set<string>()
  const result: PackageSpec[] = []

  function visit(spec: PackageSpec): void {
    if (visited.has(spec.packageName)) return
    visited.add(spec.packageName)
    for (const dep of spec.workspaceDeps) {
      const depSpec = nameToSpec.get(dep)
      if (depSpec) visit(depSpec)
    }
    result.push(spec)
  }

  for (const spec of specs) visit(spec)
  return result
}

export function generatePackageSpecs(
  estimates: PackageEstimate[],
  graph: ImportGraph,
  rootDir: string
): PackageSpec[] {
  const tsVersion = detectTsVersion(rootDir)
  const allCandidatePaths = new Set(estimates.map((e) => e.candidate.filePath))
  const packageNameMap = new Map(estimates.map((e) => [e.candidate.filePath, e.packageName]))

  const specs: PackageSpec[] = []

  for (const estimate of estimates) {
    const { packageName, candidate } = estimate
    const localName = packageName.split('/').pop() ?? packageName
    const usedExports = usedExportNames(candidate.filePath, graph)
    const workspaceDeps = detectWorkspaceDeps(
      candidate.filePath,
      allCandidatePaths,
      packageNameMap,
      graph
    )

    const packageDir = resolve(rootDir, 'packages', localName)
    const indexContent = generateIndexTs(usedExports, candidate.filePath, packageDir)
    const pkgJsonContent = generatePackageJson(packageName, workspaceDeps, tsVersion)
    const tsconfigContent = generateTsconfig()

    specs.push({
      packageName,
      localName,
      sourceFilePath: candidate.filePath,
      usedExports,
      workspaceDeps,
      files: [
        { path: resolve(packageDir, 'src', 'index.ts'), content: indexContent },
        { path: resolve(packageDir, 'package.json'), content: pkgJsonContent },
        { path: resolve(packageDir, 'tsconfig.json'), content: tsconfigContent },
      ],
    })
  }

  return topoSort(specs)
}
