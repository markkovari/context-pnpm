# Benchmarks — real-world monorepo analysis

Run against shallow clones of popular TypeScript monorepos using:
```
node packages/cli/src/index.ts analyze <path>
node packages/cli/src/index.ts estimate <path>
```

Date: 2026-04-08 | Tool version: context-pnpm @ main (JS/JSX support enabled)

---

## tRPC — `packages/server/src`

| Metric | Value |
|---|---|
| Files analysed | 89 |
| Extraction candidates | 56 (63%) |
| Not worth extracting | 33 (37%) |
| **Tokens saved / session** | **68,572** |
| Approx. cost saved / session | $0.21 (@ $3/Mtok Claude Sonnet) |

### Top 10 candidates by savings

| File | Tokens | Importers | Score | Package |
|---|---:|---:|---:|---|
| `unstable-core-do-not-import/procedureBuilder.ts` | 4,386 | 5 | 8,260 | `@trpc/unstable-core-do-not-import` |
| `unstable-core-do-not-import/stream/jsonlStreamProducer.ts` | 3,978 | 3 | 8,088 | `@trpc/unstable-core-do-not-import` |
| `unstable-core-do-not-import.ts` | 593 | 11 | 6,523 | `@trpc/unstable-core-do-not-import` |
| `unstable-core-do-not-import/router.ts` | 3,657 | 7 | 4,921 | `@trpc/unstable-core-do-not-import` |
| `unstable-core-do-not-import/types.ts` | 1,231 | 12 | 4,452 | `@trpc/unstable-core-do-not-import` |
| `unstable-core-do-not-import/http/contentType.ts` | 1,944 | 2 | 3,628 | `@trpc/unstable-core-do-not-import` |
| `unstable-core-do-not-import/utils.ts` | 692 | 18 | 3,492 | `@trpc/unstable-core-do-not-import` |
| `unstable-core-do-not-import/transformResult.ts` | 1,163 | 5 | 3,225 | `@trpc/unstable-core-do-not-import` |
| `unstable-core-do-not-import/stream/sseProducer.ts` | 2,765 | 3 | 2,193 | `@trpc/unstable-core-do-not-import` |
| `adapters/node-http/incomingMessageToRequest.ts` | 1,100 | 3 | 1,842 | `@trpc/adapters` |

**Observation:** tRPC's `unstable-core-do-not-import/` is a deep internal module with 56 files that fan out across the package. Most files are large (800–5,000 tokens) and imported by 2–18 consumers simultaneously — exactly the profile that benefits most from extraction.

---

## TanStack Query — `packages/query-core/src`

| Metric | Value |
|---|---|
| Files analysed | 31 |
| Extraction candidates | 20 (65%) |
| Not worth extracting | 11 (35%) |
| **Tokens saved / session** | **34,155** |
| Approx. cost saved / session | $0.10 (@ $3/Mtok Claude Sonnet) |

### Top 10 candidates by savings

| File | Tokens | Importers | Score | Package |
|---|---:|---:|---:|---|
| `query.ts` | 4,980 | 9 | 6,858 | `@tanstack/query` |
| `utils.ts` | 3,245 | 17 | 6,256 | `@tanstack/utils` |
| `queryClient.ts` | 4,174 | 13 | 4,342 | `@tanstack/query` |
| `queryObserver.ts` | 5,528 | 4 | 3,716 | `@tanstack/query` |
| `types.ts` | 10,521 | 17 | 3,128 | `@tanstack/query` |
| `mutation.ts` | 2,397 | 6 | 1,920 | `@tanstack/query` |
| `mutationCache.ts` | 1,728 | 3 | 1,767 | `@tanstack/query` |
| `queryCache.ts` | 1,447 | 3 | 1,473 | `@tanstack/query` |
| `timeoutManager.ts` | 1,152 | 4 | 1,216 | `@tanstack/query` |
| `thenable.ts` | 751 | 3 | 972 | `@tanstack/query` |

**Observation:** `types.ts` is 10,521 tokens — the single largest file — but its surface/total ratio is very tight (10,337/10,521 = 98%), so it contributes only 3,128 to the score despite 17 importers. Files with large hidden implementation (`query.ts`, `utils.ts`) score higher even at lower token counts. `utils.ts` in particular (17 importers, only 368 implementation tokens hidden) would immediately be a viable extraction.

---

## Radix UI Primitives — `packages/`

| Metric | Value |
|---|---|
| Files analysed | 131 |
| Extraction candidates | 5 (4%) |
| Not worth extracting | 126 (96%) |
| **Tokens saved / session** | **1,591** |
| Approx. cost saved / session | $0.005 (@ $3/Mtok Claude Sonnet) |

### Extraction candidates

| File | Tokens | Importers | Score | Package |
|---|---:|---:|---:|---|
| `react/radio-group/src/radio.tsx` | 1,429 | 1 | 1,361 | `@radix-ui/react` |
| `react/collection/src/ordered-dictionary.ts` | 3,311 | 1 | 239 | `@radix-ui/react` |
| `react/scroll-area/src/use-state-machine.tsx` | 185 | 1 | 111 | `@radix-ui/react` |
| `react/presence/src/use-state-machine.ts` | 185 | 1 | 111 | `@radix-ui/react` |
| `core/primitive/src/primitive.tsx` | 523 | 1 | 69 | `@radix-ui/core` |

**Observation:** Radix UI is already extremely well-decomposed — 131 files across ~30 packages, each with 1–5 files and very few cross-package imports. The 5 candidates are all imported by only 1 file (score barely clears the 60-token overhead threshold). This confirms the tool gives the right answer: "almost nothing to extract" on a well-structured monorepo.

---

## Summary — original three

| Repo | Files | Candidates | Savings/session |
|---|---:|---:|---:|
| tRPC `server/src` | 89 | 56 (63%) | **68,572 tkn** |
| TanStack Query `query-core/src` | 31 | 20 (65%) | **34,155 tkn** |
| Radix UI `packages/` | 131 | 5 (4%) | **1,591 tkn** |

**Key finding:** The tool correctly distinguishes between codebases that would benefit from extraction (tRPC, TanStack) and one that is already well-decomposed (Radix). The Jaccard-based threshold in ADR-008 is not a magic number — it naturally resolves to "don't bother" when a file has only 1 importer, no matter how large it is.

---

## Extended benchmarks — 8 additional repos

Run after adding JS/JSX/MJS/CJS support (`context-pnpm @ main`, 2026-04-08).

> **CJS caveat:** The analyzer extracts exports from ESM `export` declarations only. CommonJS files that use `module.exports = ...` have no ESM export nodes, so their `surfaceTokenCount` is computed as 0 — meaning 100% of their tokens are treated as "hidden". For repos that mix CJS and ESM, this inflates scores for CJS files. The numbers below are **upper-bound estimates** for JS-heavy codebases; TypeScript-only ESM repos (tRPC, TanStack, Radix) in the original three benchmarks are unaffected.

### Quick summary

| Repo | Path | Files | Candidates | Savings/session |
|---|---|---:|---:|---:|
| Next.js | `packages/next/src` | 1,417 | 892 (63%) | **4,637,240 tkn** |
| Svelte | `packages/svelte/src` | 366 | 249 (68%) | **1,465,483 tkn** |
| Vite | `packages/vite/src` | 164 | 107 (65%) | **1,399,796 tkn** |
| Vue | `packages/runtime-core/src` | 397 | 91 (23%) | **689,936 tkn** |
| Prisma | `packages/client/src` | 65 | 54 (83%) | **123,399 tkn** |
| Redwood | `packages/router/src` | 45 | 33 (73%) | **28,726 tkn** |
| Remix | `packages/fetch-router/src` | 14 | 6 (43%) | **7,821 tkn** |
| Radix UI | `packages/` | 131 | 5 (4%) | **1,591 tkn** |

```
Next.js           ████████████████████████████████████████████████  4,637,240
Svelte            █████████████████                                  1,465,483
Vite              █████████████████                                  1,399,796
Vue               ████████                                             689,936
Prisma            █                                                    123,399
Redwood           ·                                                     28,726
Remix             ·                                                      7,821
Radix UI          ·                                                      1,591
                  0        500k      1M       1.5M      2M        4.5M
```

---

### Next.js — `packages/next/src`

| Metric | Value |
|---|---|
| Files analysed | 1,417 |
| Extraction candidates | 892 (63%) |
| Not worth extracting | 525 (37%) |
| **Tokens saved / session** | **4,637,240** |
| Approx. cost saved / session | $13.91 (@ $3/Mtok Claude Sonnet) |

**Observation:** Next.js `packages/next/src` is the largest codebase in the dataset by a wide margin. It is a deeply interconnected monolith — server infrastructure, client runtime, CLI tooling, and build system co-located in one package. The sheer file count (1,417) and dense cross-imports mean that an AI session reading any entry point drags in enormous amounts of unrelated internals. The 63% extraction rate mirrors tRPC and Vite, suggesting this ratio is a property of "large monolithic src/" codebases in general.

---

### Svelte — `packages/svelte/src`

| Metric | Value |
|---|---|
| Files analysed | 366 |
| Extraction candidates | 249 (68%) |
| Not worth extracting | 117 (32%) |
| **Tokens saved / session** | **1,465,483** |
| Approx. cost saved / session | $4.40 (@ $3/Mtok Claude Sonnet) |

**Observation:** Svelte's compiler and runtime are co-located in one package, with the compiler's AST transformation stages importing each other heavily. JS support was required — Svelte's runtime uses `.js` files directly. The 68% extraction rate is the second-highest across all repos, suggesting the Svelte codebase has a large hidden-implementation body relative to its exported surface.

---

### Vite — `packages/vite/src`

| Metric | Value |
|---|---|
| Files analysed | 164 |
| Extraction candidates | 107 (65%) |
| Not worth extracting | 57 (35%) |
| **Tokens saved / session** | **1,399,796** |
| Approx. cost saved / session | $4.20 (@ $3/Mtok Claude Sonnet) |

**Observation:** Vite's build pipeline (`node/` subdirectory) contains large plugin, optimizer, and server files that are each imported by multiple consumers. Despite being smaller than Next.js (164 vs 1,417 files), Vite's per-file hidden-token density is high — many files are 2,000–8,000 tokens with a small exported surface.

---

### Vue — `packages/runtime-core/src`

| Metric | Value |
|---|---|
| Files analysed | 397 |
| Extraction candidates | 91 (23%) |
| Not worth extracting | 306 (77%) |
| **Tokens saved / session** | **689,936** |
| Approx. cost saved / session | $2.07 (@ $3/Mtok Claude Sonnet) |

**Observation:** Vue `runtime-core` has a notably lower extraction rate (23%) than the other large repos. This reflects Vue's architecture: many files are type-heavy declaration files or focused single-concern modules with a high surface/total ratio. The 77% "not worth extracting" rate means Vue already has better API/implementation separation than most, even within a monolithic package.

---

### Prisma — `packages/client/src`

| Metric | Value |
|---|---|
| Files analysed | 65 |
| Extraction candidates | 54 (83%) |
| Not worth extracting | 11 (17%) |
| **Tokens saved / session** | **123,399** |
| Approx. cost saved / session | $0.37 (@ $3/Mtok Claude Sonnet) |

**Observation:** Prisma Client has the highest extraction rate (83%) of any repo in the dataset. Its generated client code, query engine bindings, and type system utilities are tightly interconnected — almost every file imports implementation details from multiple others. Small file count (65) but extremely high hidden-token density per file.

---

### Redwood — `packages/router/src`

| Metric | Value |
|---|---|
| Files analysed | 45 |
| Extraction candidates | 33 (73%) |
| Not worth extracting | 12 (27%) |
| **Tokens saved / session** | **28,726** |
| Approx. cost saved / session | $0.09 (@ $3/Mtok Claude Sonnet) |

**Observation:** Redwood Router is a moderately-sized package with a high extraction rate (73%). Router internals (history, matching, context) are imported across many consumer files. Savings are meaningful at 28,726 tokens/session — comparable to what a well-structured extraction plan would save.

---

### Remix — `packages/fetch-router/src`

| Metric | Value |
|---|---|
| Files analysed | 14 |
| Extraction candidates | 6 (43%) |
| Not worth extracting | 8 (57%) |
| **Tokens saved / session** | **7,821** |
| Approx. cost saved / session | $0.02 (@ $3/Mtok Claude Sonnet) |

**Observation:** Remix `fetch-router` is a small, focused package. The 43% extraction rate and modest savings (7,821 tokens) reflect its intentional narrowness — Remix has already decomposed its routing layer into a separate package, which is exactly the pattern this tool recommends. This is a partial "already clean" result analogous to Radix UI.

---

## What actually drives token waste

Analysis across 26 files from 4 codebases (tRPC, TanStack, monolith fixture, sample-app fixture).

### Score formula

```
score = (total_tokens − surface_tokens) × importer_count
```

- `total_tokens` — full file token count (tiktoken cl100k_base)
- `surface_tokens` — only the lines that constitute exported declarations
- `importer_count` — number of files that import this file

**Extract when `score > 60`** — that's the overhead of a `package.json` + `index.ts` boilerplate.

The `estimate` command reports **net savings**: each candidate's `score − 60` is summed to give `totalSavingsPerSession`. The `analyze` command shows raw scores. The two commands use the same underlying number; `estimate` just deducts the per-package overhead from each candidate before summing.

### OLS regression results

![tokens vs score](img/plot1_tokens_vs_score.svg)

**File size: R² = 0.175.** TanStack's `types.ts` is 10,521 tokens but scores only 3,128 — 98% of it is surface. `utils(trpc)` at 692 tokens scores 3,492 because its hidden body is large and 18 files import it.

![importers vs score](img/plot2_importers_vs_score.svg)

**Importer count: R² = 0.147.** `jsonlStreamProducer` has 3 importers but scores 8,088 because each pulls in ~2,696 hidden tokens. `types.ts` has 17 importers but near-zero score.

![hidden tokens vs score](img/plot3_hidden_tokens_vs_score.svg)

**Hidden tokens: R² = 0.414** — strongest single predictor, but score is multiplicative (`hidden × importers`). Both dimensions matter.

### Break-even curve

![break-even](img/plot4_breakeven.svg)

Once a file has **more than 60** hidden tokens, a single importer is enough to justify extraction. The threshold is strict (`score > 60`, not `≥`), so the minimum importer count is `ceil(61 / hidden_tokens)` for integer arithmetic — a file with exactly 60 hidden tokens needs 2 importers (60×2=120 > 60), not 1.

| Hidden tokens | Min importers needed | Reasoning |
|---:|---:|---|
| 10 | 7 | 10×7=70 > 60; 10×6=60 — not strictly greater |
| 20 | 4 | 20×4=80 > 60; 20×3=60 — not strictly greater |
| 30 | 3 | 30×3=90 > 60; 30×2=60 — not strictly greater |
| 60 | 2 | 60×2=120 > 60; 60×1=60 — not strictly greater |
| 61+ | 1 | 61×1=61 > 60 ✓ |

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
