# context-pnpm

Every file your AI assistant reads to understand a dependency is loaded in full — including implementation details it will never use. For a busy utility module, that's thousands of tokens of waste, on every session, across every file that imports it.

**`context-pnpm` finds those files, tells you exactly how many tokens they're costing per session, and optionally extracts them into workspace packages with minimal public APIs** — so future sessions read only what they actually need.

## What this tool does

- **Finds over-exposed files** — scans your TypeScript codebase for files where the implementation body dwarfs the public API, and those files are imported widely
- **Quantifies the cost** — shows tokens wasted per AI session per file, so you can prioritise what to fix
- **Fixes it automatically** — scaffolds pnpm workspace packages with minimal re-export surfaces, rewrites all import paths, updates `pnpm-workspace.yaml`

All mutation commands are **dry-run by default**. Nothing is written without `--apply`.

## Run it as a Claude Code hook

Wire `estimate` as a `SessionStart` hook to automatically surface context-bloat whenever you open a session:

```json
// .claude/settings.json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "npx context-pnpm estimate . 2>/dev/null | grep -E 'Total|No extraction'"
          }
        ]
      }
    ]
  }
}
```

If the codebase is clean, you see: `No extraction candidates`. If it has drifted, you see the token savings waiting to be unlocked — before you've written a single line of code.

For CI, add a pre-commit git hook or a `PreToolUse` hook that warns when a newly-created file crosses the extraction threshold.

## Quick start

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
```

## When is it worth it?

### Step 1: always run the audit

`analyze` and `estimate` are read-only and finish in ~2 seconds. There's no reason not to run them. The output is a number: tokens wasted per session. If that number is zero or near-zero, your codebase is already clean and you're done. If it's in the thousands, you have a decision to make.

### Step 2: decide whether to extract

Extraction makes sense when a file is both **widely imported** and **implementation-heavy**. The two questions to ask:

- Is this file stable? (a logger, DB client, config loader, HTTP adapter — things that don't change every sprint)
- Is it imported by 3 or more other files?

If both are yes and the score is above ~500, extraction pays for itself quickly. If the file is under active development or has only 1–2 importers, leave it alone and re-check later.

### The maintenance cost is real but small

Extraction adds one `index.ts` re-export file per package. For stable shared infrastructure this is set-and-forget overhead. For fast-moving modules it becomes a synchronisation chore — add an export to the source, add it to the re-export, update the workspace. Not catastrophic, but not free either.

The right time to extract is when a module has found its shape. Too early and you're maintaining an extra layer through churn. Too late and you've already spent tokens on waste for months.

| Codebase pattern | Likely outcome |
|---|---|
| Monolithic `src/` with shared utilities imported everywhere | Many candidates, thousands of tokens saved per session |
| One deep internal module with many consumers | Few files, but high per-file scores |
| Already decomposed into small focused modules | Zero or near-zero candidates — nothing to do |
| Mostly type declaration files | Near-zero scores regardless of size — types are almost entirely surface |
| Single-importer files throughout | All below threshold — correctly skipped |

---

## Benchmarks — real-world monorepos

| Codebase | Files | Candidates | Saves / session |
|---|---:|---:|---:|
| tRPC `packages/server/src` | 89 | 56 (63%) | **68,572 tokens** |
| TanStack Query `packages/query-core/src` | 31 | 20 (65%) | **34,155 tokens** |
| `fixtures/monolith-service` | 10 | 3 (30%) | **9,936 tokens** |
| `fixtures/sample-app` | 5 | 1 (20%) | **234 tokens** |
| Radix UI `packages/` | 131 | 5 (4%) | **1,591 tokens** |
| `fixtures/decomposed-app` | 6 | 0 (0%) | 0 |

Pricing reference: Claude Sonnet input at $3 / 1M tokens.

```
tRPC server/src       ████████████████████████████████████████████████  68,572
TanStack query-core   ████████████████████████                          34,155
monolith fixture      ███████                                            9,936
Radix UI packages     █                                                  1,591
sample-app            ·                                                    234
decomposed-app        ·                                                      0
                      0        10k       20k       30k       40k       70k
```

<details>
<summary>tRPC — 68,572 tokens/session (~$0.21/session)</summary>

`unstable-core-do-not-import/` is a deep internal module — 56 files that fan out to 2–18 consumers each. Every adapter file that gets read by an AI session drags in the full internals of the procedure builder, router, and streaming infrastructure, even when it only needs one or two types.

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

An AI assistant working on a tRPC adapter currently reads ~4,000 tokens of procedure-builder internals it never touches. After extraction, it reads only the ~200-token surface of each package.

</details>

<details>
<summary>TanStack Query — 34,155 tokens/session (~$0.10/session)</summary>

`query-core` is a tightly interconnected graph — 31 files, 20 of which are heavily cross-imported. `utils.ts` alone is imported by 17 files; `queryClient.ts` by 13. Because the implementation bodies are large relative to their public APIs, the hidden-token cost is substantial.

```
query.ts          ██████████████████████████████████████████████████  6,858
utils.ts          █████████████████████████████████████████████       6,256
queryClient.ts    ██████████████████████████████                      4,342
queryObserver.ts  ██████████████████████████                          3,716
types.ts          ██████████████████████                              3,128  ← 10,521 tokens but 98% surface
                  0      1k     2k     3k     4k     5k     7k
```

`types.ts` is the largest file (10,521 tokens) but scores fifth because 98% of it is surface. `utils.ts` scores second despite being half the size, because its implementation body is large relative to what callers use.

</details>

<details>
<summary>Radix UI — 1,591 tokens/session (already well-decomposed)</summary>

Only 5 candidates from 131 files, all with a single importer. Radix UI is already extensively decomposed into ~30 packages with 1–5 files each and minimal internal coupling. This is the **correct answer** — the tool should say "nothing to do" on a well-structured monorepo, and it does.

```
Scores > 60 (extract):  ██ 5 files
Scores ≤ 60 (skip):     ████████████████████████████████████████████████████████████████ 126 files
```

</details>

<details>
<summary>Synthetic fixtures — two deliberate extremes</summary>

**`fixtures/monolith-service`** — a 10-file service where `db.ts`, `logger.ts`, and `config.ts` are each imported by every other module. Scores: 3,906 / 3,366 / 2,844. Saves 9,936 tokens/session. Represents the most common anti-pattern.

**`fixtures/decomposed-app`** — 6 small focused files, each imported by 1–2 consumers. Zero extraction candidates. Confirms the tool gives the correct negative result on already-clean code.

</details>

---

## What actually drives token waste

The biggest surprise from real-world data: **file size doesn't predict waste**. What matters is how much of a file is implementation vs. exported API, multiplied by how many files import it.

A 10,000-token type declaration file with 98% exports barely registers. A 700-token utility module with a large implementation body, imported by 18 files, costs more than almost anything else in the dataset.

### Score formula

```
score = (total_tokens − surface_tokens) × importer_count
```

- `total_tokens` — full file token count (tiktoken cl100k_base)
- `surface_tokens` — only the lines that constitute exported declarations
- `importer_count` — number of files that import this file

**Extract when `score > 60`** — that's the overhead of a `package.json` + `index.ts` boilerplate. If the savings don't beat that threshold, the tool says "don't bother".

### Why file size alone tells you nothing

![tokens vs score](docs/img/plot1_tokens_vs_score.svg)

R² = 0.175. TanStack's `types.ts` is 10,521 tokens but scores only 3,128 — 98% of it is surface. `utils(trpc)` at 692 tokens scores 3,492 because its hidden implementation body is large and 18 files import it.

### Why importer count alone isn't enough either

![importers vs score](docs/img/plot2_importers_vs_score.svg)

R² = 0.147. `jsonlStreamProducer` has only 3 importers but scores 8,088 because each import pulls in ~2,696 hidden tokens. `types.ts` has 17 importers but a near-zero score.

### Hidden tokens is the strongest single predictor

![hidden tokens vs score](docs/img/plot3_hidden_tokens_vs_score.svg)

R² = 0.414 — but still only explains ~41% of variance. Score is multiplicative (`hidden × importers`), not linear on either factor alone. Both dimensions matter.

### Break-even: when does extraction pay off?

![break-even](docs/img/plot4_breakeven.svg)

Once a file has more than 60 hidden tokens, even a **single importer** justifies extraction. The curve is `ceil(60 / hidden_tokens)`.

| Hidden tokens | Min importers needed |
|---:|---:|
| 10 | 6 |
| 20 | 3 |
| 30 | 2 |
| 60 | 1 |
| 100+ | 1 |

### Quick estimate without running the tool

```
predicted_score ≈ file_tokens × hidden_ratio × importer_count

typical hidden_ratio by file type:
  service / client / adapter files:    60–90%
  utility / helper files:              50–80%
  type declaration files (types.ts):    2–10%
  index / barrel files (index.ts):      0–20%
```

A 1,000-token service file at 70% hidden ratio imported by 5 files: `700 × 5 = 3,500` — well above the threshold.

---

## How the scaffold works

The scaffold generates:
- `packages/<name>/src/index.ts` — re-exports only the symbols actually used externally
- `packages/<name>/package.json` — with `workspace:*` deps if the package imports another candidate
- `packages/<name>/tsconfig.json` — extends root `tsconfig.base.json`

Import paths in consuming files are rewritten from relative (`../utils/format.ts`) to package specifiers (`@my-app/utils`). Package names are derived from the target project's own `package.json` name field — no configuration needed.

---

## Development

```bash
pnpm install
pnpm test                 # 45 tests
pnpm -r run typecheck     # tsc --noEmit across all packages
```

See [CLAUDE.md](./CLAUDE.md) for architecture details and [docs/conclusions.md](./docs/conclusions.md) for the full analysis with plots.
