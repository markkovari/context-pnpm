# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm test                  # run all tests (vitest, all packages)
pnpm -r run typecheck      # tsc --noEmit across all packages
pnpm install               # install / sync workspace links after package.json changes

# run a single test file
pnpm vitest run packages/analyzer/src/analyzer.test.ts
```

## Architecture

This is a pnpm workspace tool (`context-pnpm`) that measures token waste in TypeScript codebases and scaffolds extraction packages to reduce it.

### Packages

| Package | Purpose |
|---|---|
| `@context-pnpm/analyzer` | Builds the import graph via `@typescript-eslint/typescript-estree`; counts tokens via `tiktoken` WASM (cl100k_base) |
| `@context-pnpm/estimator` | Pure savings math (ADR-008 formal model); derives package names from the target project's `package.json` |
| `@context-pnpm/scaffolder` | Generates `package.json` / `src/index.ts` / `tsconfig.json` per candidate; rewrites import paths via regex |
| `@context-pnpm/cli` | Entry point — dispatches `analyze | estimate | scaffold | verify | rebalance` |

### Data flow

```
buildGraph(rootDir)              ← analyzer
  → ImportGraph { files: Map<path, FileNode>, rawEdges }
    → estimateSavings(graph, rootDir)    ← estimator
        → EstimationResult { estimates: PackageEstimate[] }
          → generatePackageSpecs(estimates, graph, rootDir)   ← scaffolder
              → PackageSpec[] (topoSorted)
                → computeRewritesForSpec(spec, importerPaths) ← scaffolder
```

### Key types

- `FileNode` — `{ filePath, tokenCount, surfaceTokenCount, exportedSymbols, importedBy[], imports[] }`
- `ExtractionCandidate` — `{ filePath, tokenCount, surfaceTokenCount, importerCount, score, shouldExtract }`
- `PackageEstimate` — candidate + derived `packageName` + `netSavingsPerSession`
- `PackageSpec` — estimate + generated `files[]` (content ready to write)
- `FileRewrite` — `{ filePath, originalContent, newContent }`

### Extraction model (ADR-008)

All decisions are pure functions in `packages/estimator/src/decisions.ts`:

```
savings(T, S, I) = (T - S) * I
shouldExtract    = savings > PACKAGE_OVERHEAD_TOKENS (60)
shouldInline     = savings ≤ 60
shouldMerge(A,B) = mergedSavings + 60 > savings(A) + savings(B)
shouldSplit(P)   = savings(PA) + savings(PB) - 60 > savings(P)
```

### Package naming (ADR-005)

Derived from the **target** project's root `package.json name`:
- `"my-app"` → scope `@my-app`
- `"@acme/platform"` → scope `@acme`
- Package name = `scope` + top-level directory under `src/`: `src/utils/format.ts` → `@my-app/utils`

### tsconfig conventions

All packages extend `tsconfig.base.json` which sets `NodeNext` module resolution, `allowImportingTsExtensions: true`, and `noEmit: true`. Use `.ts` extensions in all local imports. Tests use `fileURLToPath(import.meta.url)` + `dirname()` (not `import.meta.dirname`).

### Fixture

`fixtures/sample-app/` is a real npm package (`@sample-app/core`) used by the scaffolder integration tests. Its `src/utils/format.ts` is imported by 3 files, making it a reliable extraction candidate for testing.

### CLI commands

All commands are dry-run safe by default; mutation requires explicit flags:
- `scaffold --apply` — write files
- `verify --test` — also run the project's test script
- `rebalance` — read-only analysis only (no `--apply` yet)
