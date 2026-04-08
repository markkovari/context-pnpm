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

## What actually drives token waste

Analysis across 26 files from 4 codebases shows that **file size is a poor predictor** of extraction value. The score formula captures the real driver: hidden implementation body × fan-out.

### File size vs. score (R² = 0.175)

![tokens vs score](docs/img/plot1_tokens_vs_score.svg)

TanStack's `types.ts` is 10,521 tokens — the largest file in the dataset — but scores only 3,128 because 98% of it is exported declarations (surface). Meanwhile `utils(trpc)` at 692 tokens scores 3,492 because its implementation body is large relative to its public surface, and 18 files import it.

### Importer count vs. score (R² = 0.147)

![importers vs score](docs/img/plot2_importers_vs_score.svg)

Fan-out alone is equally weak. `jsonlStreamProducer` has only 3 importers but scores 8,088 because each import pulls in ~2,696 hidden tokens. More importers don't guarantee high score if the file is mostly surface.

### Hidden tokens vs. score (R² = 0.414)

![hidden tokens vs score](docs/img/plot3_hidden_tokens_vs_score.svg)

Hidden tokens per importer is the strongest single predictor — but score is multiplicative (`hidden × importers`), so neither variable alone explains more than ~41% of variance. Both factors matter.

### Break-even: minimum importers needed

![break-even](docs/img/plot4_breakeven.svg)

Once `hidden_tokens > 60`, even a **single importer** justifies extraction. The curve is `ceil(60 / hidden_tokens)`. All real data points fall in the EXTRACT zone.

**Lookup table** — minimum importers needed before extraction pays off:

| Hidden tokens | Min importers |
|---:|---:|
| 10 | 6 |
| 20 | 3 |
| 30 | 2 |
| 60 | 1 |
| 100+ | 1 |

### Prediction model

For a file you haven't analysed yet:

```
predicted_score ≈ file_tokens × hidden_ratio × importer_count

typical hidden_ratio by file type:
  service / client / adapter files:    60–90%
  utility / helper files:              50–80%
  type declaration files (types.ts):    2–10%
  index / barrel files (index.ts):      0–20%
```

A 1,000-token service file at 70% hidden ratio imported by 5 files has a predicted score of `700 × 5 = 3,500` — well above the 60-token threshold.

---

## Benchmarks — real-world monorepos

Run against shallow clones of three popular TypeScript open-source monorepos and two synthetic fixtures.

### Summary

| Codebase | Files | Candidates | Saves / session |
|---|---:|---:|---:|
| tRPC `packages/server/src` | 89 | 56 (63%) | **68,572 tokens** |
| TanStack Query `packages/query-core/src` | 31 | 20 (65%) | **34,155 tokens** |
| `fixtures/monolith-service` | 10 | 3 (30%) | **9,936 tokens** |
| `fixtures/sample-app` | 5 | 1 (20%) | **234 tokens** |
| Radix UI `packages/` | 131 | 5 (4%) | **1,591 tokens** |
| `fixtures/decomposed-app` | 6 | 0 (0%) | 0 |

Pricing reference: Claude Sonnet input at $3 / 1M tokens.

#### Tokens saved per session

```
tRPC server/src       ████████████████████████████████████████████████  68,572
TanStack query-core   ████████████████████████                          34,155
monolith fixture      ███████                                            9,936
Radix UI packages     █                                                  1,591
sample-app            ·                                                    234
decomposed-app        ·                                                      0
                      0        10k       20k       30k       40k       70k
```

#### Extraction rate (% of files worth extracting)

```
TanStack query-core   █████████████████████████████████████████████████████  65%
tRPC server/src       ████████████████████████████████████████████████████   63%
monolith fixture      ████████████████████                                   30%
sample-app            ████████████                                           20%
Radix UI packages     ███                                                     4%
decomposed-app        ·                                                       0%
                      0%                  25%                 50%           65%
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

Notable: `types.ts` is the largest file (10,521 tokens) but scores fifth because 98% of it is surface — almost no hidden implementation. `utils.ts` scores second despite being half the size, because its implementation body is large relative to what callers use.

**Use case:** A developer building a custom query framework reads `queryClient.ts` + `query.ts` + `utils.ts` on every session — roughly 12,400 tokens to access ~500 tokens of public API.

---

### Radix UI — 1,591 tokens/session saved (~$0.005/session)

Only 5 candidates from 131 files, all with a single importer. This is the **correct answer** — Radix UI is already extensively decomposed into ~30 packages with 1–5 files each and minimal internal coupling.

```
Scores > 60 (extract):  ██ 5 files
Scores ≤ 60 (skip):     ████████████████████████████████████████████████████████████████ 126 files
```

**Use case / validation:** If you run this tool on a well-structured monorepo, it should say "nothing to do". Radix confirms this.

---

### Synthetic fixtures — two deliberate extremes

**`fixtures/monolith-service`** — a 10-file service where `db.ts`, `logger.ts`, and `config.ts` are each imported by every other module. Scores: 3,906 / 3,366 / 2,844. Saves 9,936 tokens/session. Designed to represent the most common anti-pattern.

**`fixtures/decomposed-app`** — 6 small focused files, each imported by 1–2 consumers. Zero extraction candidates. Confirms the tool gives the correct negative result on already-clean code.

---

## When to use this tool

| Situation | Expected result |
|---|---|
| Monolithic `src/` with shared utilities imported everywhere | High candidate count, large savings |
| Service with one deep internal module (like tRPC's `unstable-core-do-not-import`) | Many candidates, high per-file scores |
| Already-decomposed monorepo (like Radix UI) | Few or zero candidates — tool confirms good structure |
| A file with 1 importer, no matter how large | Score below threshold — correctly not recommended |
| A tiny utility (< 60 hidden tokens × importers) | Not recommended — overhead exceeds savings |
| A type-declaration file (types.ts, interfaces.ts) | Near-zero score regardless of size — 2–10% hidden ratio |

## Is it worth applying the scaffold?

**Run `analyze` + `estimate` on any codebase** — it's read-only and takes ~2 seconds. The numbers tell you immediately whether there's a problem worth fixing.

**Apply the scaffold** when:
- Score per candidate is well above 500 (meaningful savings, not marginal)
- The file is stable and unlikely to be heavily restructured soon
- You run AI sessions against the codebase regularly

**Don't apply** when:
- The file is under active refactoring
- You only have 1–2 importers per candidate
- The codebase is already decomposed (tool will tell you this)

The extraction adds a small maintenance cost: an `index.ts` re-export layer and an extra package in `pnpm-workspace.yaml`. For stable shared infrastructure (loggers, DB clients, config loaders) this is negligible. For rapidly evolving modules, wait until the shape stabilises.

## Development

```bash
pnpm install
pnpm test                 # 45 tests
pnpm -r run typecheck     # tsc --noEmit across all packages
```

See [CLAUDE.md](./CLAUDE.md) for architecture details and [docs/conclusions.md](./docs/conclusions.md) for the full analysis with plots.
