# context-pnpm

**Measure and eliminate the token tax your TypeScript codebase charges AI coding assistants.**

Every time Claude Code (or any AI assistant) reads a file to understand a dependency, it ingests the entire implementation — private helpers, internal state, re-exported types, comments — even if the caller only ever uses two exported functions. Multiply that by how often the file is imported across your codebase and across sessions, and the wasted context adds up fast.

`context-pnpm` measures that waste precisely, ranks your files by how much they over-expose, and scaffolds pnpm workspace packages with minimal public APIs — so future sessions read only what they actually need.

## The problem

One utility file:
```
totalTokens   = 1,000
surfaceTokens =    80  (the two functions callers actually use)
importerCount =    10  (files that import it)

tokens wasted per session = (1000 - 80) × 10 = 9,200
```

After extraction into a workspace package with a minimal `index.ts`:
```
tokens per session = 80 × 10 = 800   (12× reduction)
```

The extraction threshold is `score > 60` — the overhead of a `package.json` + `index.ts` boilerplate in tokens. If the savings don't beat that threshold, the tool says "don't bother".

## Commands

```bash
# Rank all files by extraction value (dry-run, safe to run anywhere)
npx context-pnpm analyze   <path>

# Show projected token savings per Claude session
npx context-pnpm estimate  <path>

# Preview scaffold plan (dry-run)
npx context-pnpm scaffold  <path>

# Write packages + rewrite imports + update pnpm-workspace.yaml
npx context-pnpm scaffold  <path> --apply

# Type-check the project after scaffolding
npx context-pnpm verify    <path>

# Identify merge/split/inline/extract opportunities on an existing workspace
npx context-pnpm rebalance <path>
npx context-pnpm rebalance <path> --apply   # executes EXTRACT actions
```

All mutation commands are **dry-run by default**. Nothing is written without `--apply`.

## How it works

**Score** per file: `(totalTokens − surfaceTokens) × importerCount`

- `totalTokens` — full file token count via tiktoken cl100k_base
- `surfaceTokens` — only the lines that constitute exported declarations
- `importerCount` — number of files that import this file

**Extract** when `score > 60` (package overhead: `package.json` + `index.ts` boilerplate ≈ 60 tokens).

The scaffold generates:
- `packages/<name>/src/index.ts` — re-exports only the symbols actually used externally
- `packages/<name>/package.json` — with `workspace:*` deps if the package imports another candidate
- `packages/<name>/tsconfig.json` — extends root `tsconfig.base.json`

Import paths in consuming files are rewritten from relative (`../utils/format.ts`) to package specifiers (`@my-app/utils`).

Package names are derived from the target project's own `package.json` name field — no configuration needed.

---

## Benchmarks — real-world monorepos

Run against shallow clones of three popular TypeScript open-source monorepos.

### Summary

| Repo | Analysed | Candidates | Saves / session |
|---|---:|---:|---:|
| tRPC `packages/server/src` | 89 files | 56 (63%) | **68,572 tokens** |
| TanStack Query `packages/query-core/src` | 31 files | 20 (65%) | **34,155 tokens** |
| Radix UI `packages/` | 131 files | 5 (4%) | **1,591 tokens** |

Pricing reference: Claude Sonnet input at $3 / 1M tokens.

#### Tokens saved per session

```
tRPC server/src       ████████████████████████████████████████████████  68,572
TanStack query-core   ████████████████████████                          34,155
Radix UI packages     █                                                   1,591
                      0        10k       20k       30k       40k       70k
```

#### Extraction rate (% of files worth extracting)

```
TanStack query-core   █████████████████████████████████████████████████████  65%
tRPC server/src       ████████████████████████████████████████████████████   63%
Radix UI packages     ███                                                      4%
                      0%                  25%                 50%           65%
```

#### File counts: candidates vs total

```
tRPC server/src      ████████████████████████████ 56 candidates
                     ████████████████████████████████████████████████████████ 89 total

TanStack query-core  ████████████████████████████████████████ 20 candidates
                     ██████████████████████████████████████████████████████████████ 31 total

Radix UI packages    ██ 5 candidates
                     ████████████████████████████████████████████████████████████████████████████████ 131 total
```

---

### tRPC — 68,572 tokens/session saved (~$0.21/session)

`unstable-core-do-not-import/` is a deep internal module — 56 files that fan out to 2–18 consumers each. Every adapter file that gets read by an AI session drags in the full internals of the procedure builder, router, and streaming infrastructure, even when it only needs one or two types.

Top 5 candidates by score:

```
procedureBuilder.ts         ████████████████████████████████████████  8,260
jsonlStreamProducer.ts      ███████████████████████████████████████   8,088
unstable-core-do-not-import ████████████████████████████████          6,523
router.ts                   ████████████████████████                  4,921
types.ts                    █████████████████████                     4,452
                            0      2k     4k     6k     8k
```

| File | Tokens | Importers | Score |
|---|---:|---:|---:|
| `unstable-core-do-not-import/procedureBuilder.ts` | 4,386 | 5 | 8,260 |
| `unstable-core-do-not-import/stream/jsonlStreamProducer.ts` | 3,978 | 3 | 8,088 |
| `unstable-core-do-not-import.ts` | 593 | 11 | 6,523 |
| `unstable-core-do-not-import/router.ts` | 3,657 | 7 | 4,921 |
| `unstable-core-do-not-import/types.ts` | 1,231 | 12 | 4,452 |

**Use case:** An AI assistant working on a tRPC adapter currently reads ~4,000 tokens of procedure-builder internals it never touches. After extraction, it reads only the ~200-token surface of each package.

---

### TanStack Query — 34,155 tokens/session saved (~$0.10/session)

`query-core` is a tightly interconnected graph — 31 files, 20 of which are heavily cross-imported. `utils.ts` alone is imported by 17 files; `queryClient.ts` by 13. Because the implementation bodies are large relative to their public APIs, the hidden-token cost is substantial.

Top 5 candidates by score:

```
query.ts          ██████████████████████████████████████████████████  6,858
utils.ts          █████████████████████████████████████████████       6,256
queryClient.ts    ██████████████████████████████                      4,342
queryObserver.ts  ██████████████████████████                          3,716
types.ts          ██████████████████████                              3,128  ← 10,521 tokens but 98% surface
                  0      1k     2k     3k     4k     5k     7k
```

| File | Tokens | Importers | Score |
|---|---:|---:|---:|
| `query.ts` | 4,980 | 9 | 6,858 |
| `utils.ts` | 3,245 | 17 | 6,256 |
| `queryClient.ts` | 4,174 | 13 | 4,342 |
| `queryObserver.ts` | 5,528 | 4 | 3,716 |
| `types.ts` | 10,521 | 17 | 3,128 |

Notable: `types.ts` is the largest file (10,521 tokens) but scores fifth because 98% of it is surface — almost no hidden implementation. `utils.ts` scores second despite being half the size, because its implementation body is large relative to what callers use.

**Use case:** A developer building a custom query framework adaptation reads `queryClient.ts` + `query.ts` + `utils.ts` + their mutual deps on every session — roughly 12,400 tokens of reading to access ~500 tokens of public API.

---

### Radix UI — 1,591 tokens/session saved (~$0.005/session)

Only 5 candidates from 131 files, all with a single importer. This is the **correct answer** — Radix UI is already extensively decomposed into ~30 packages with 1–5 files each and minimal internal coupling.

Score distribution — almost everything is below the 60-token threshold:

```
Scores > 60 (extract):  ██ 5 files
Scores ≤ 60 (skip):     ████████████████████████████████████████████████████████████████ 126 files
```

The model's extraction threshold (score > 60) naturally resolves to "don't bother" for single-importer files no matter how large, because duplicating the file's overhead into a new package costs as much as the savings.

**Use case / validation:** If you run this tool on a well-structured monorepo, it should say "nothing to do". Radix confirms this.

---

## When to use this tool

| Situation | Expected result |
|---|---|
| Monolithic `src/` with shared utilities imported everywhere | High candidate count, large savings |
| Service with one deep internal module (like tRPC's `unstable-core-do-not-import`) | Many candidates, high per-file scores |
| Already-decomposed monorepo (like Radix UI) | Few or zero candidates — tool confirms good structure |
| A file with 1 importer, no matter how large | Score below threshold — correctly not recommended |
| A tiny utility (< 60 hidden tokens × importers) | Not recommended — overhead exceeds savings |

## Development

```bash
pnpm install
pnpm test                 # 45 tests
pnpm -r run typecheck     # tsc --noEmit across all packages
```

See [CLAUDE.md](./CLAUDE.md) for architecture details and [docs/plan.md](./docs/plan.md) for the full ADR set.
