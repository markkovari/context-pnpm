# Conclusions: code size, structure, and token cost

Analysis across 26 files from 4 codebases:
tRPC `server/src` (10 files), TanStack `query-core/src` (10 files),
`fixtures/monolith-service` (3 candidates), `fixtures/sample-app` + `fixtures/decomposed-app` (6 below-threshold files).

---

## Plot 1 — File size (tokens) vs. extraction score

![tokens vs score](img/plot1_tokens_vs_score.svg)

**OLS R² = 0.175.** File size is a poor predictor of extraction value.

The most striking example: TanStack's `types.ts` is 10,521 tokens — the largest file in the dataset — but scores only 3,128 because 98% of it is exported declarations. Meanwhile `utils(trpc)` (692 tokens) scores 3,492 because its implementation body is large relative to its public surface, and 18 files import it.

---

## Plot 2 — Importer count vs. extraction score

![importers vs score](img/plot2_importers_vs_score.svg)

**OLS R² = 0.147.** Fan-out (importer count) alone is also a weak predictor.

`jsonlStreamProducer` has only 3 importers but scores 8,088 because each importer pulls in ~2,696 hidden tokens. `types.ts` has 17 importers but low score because almost nothing is hidden. The OLS line is nearly flat relative to the data scatter.

---

## Plot 3 — Hidden tokens vs. extraction score

![hidden tokens vs score](img/plot3_hidden_tokens_vs_score.svg)

**OLS R² = 0.414.** Hidden tokens per importer is the strongest single predictor — but still explains less than half the variance.

The reason is that score is the *product* of hidden tokens and importers, not a linear function of either alone. Nonetheless, hidden token count is a reliable heuristic: files with `hidden < 100` tokens are almost never worth extracting regardless of importer count.

---

## Why no single variable is a sufficient predictor

Score is defined as:

```
score = (total_tokens − surface_tokens) × importer_count
       = hidden_tokens_per_file × importer_count
```

This is multiplicative — high scores require *both* factors to be large. Regressing on either alone leaves the other as unexplained variance. A file can score high with:
- large hidden body + few importers (`jsonlStreamProducer`: 2,696 hidden × 3)
- small hidden body + many importers (`utils(trpc)`: 194 hidden × 18 = 3,492)

Neither dimension alone predicts the product well. The correct mental model is a 2D heatmap, not a line.

---

## Break-even: minimum importers needed

Given a file's hidden token count, this curve shows when extraction pays off (overhead = 60 tokens):

![break-even curve](img/plot4_breakeven.svg)

Once `hidden_tokens > 60`, even a **single importer** justifies extraction. In practice, files with meaningful implementation bodies (>100 hidden tokens) almost always meet the threshold as soon as 2+ files import them.

### Lookup table

| Hidden tokens | Min importers for extraction |
|---:|---:|
| 10 | 6 |
| 20 | 3 |
| 30 | 2 |
| 60 | 1 |
| 100+ | 1 |

---

## What the new fixtures confirm

| Fixture | Pattern | Candidates | Savings/session |
|---|---|---:|---:|
| `monolith-service` | 3 shared modules, 6 consumers | 3 (30%) | **9,936 tkn** |
| `sample-app` | 1 utility, 3 consumers | 1 (20%) | **234 tkn** |
| `decomposed-app` | small focused files, no cross-cutting deps | 0 (0%) | 0 |

`monolith-service` demonstrates the pattern most worth fixing: a small number of large, heavily-imported internal modules (`db.ts`, `logger.ts`, `config.ts`) used by every other file. Each has a large implementation body and a narrow public API.

`decomposed-app` confirms the negative case: when files are already small and each has only 1–3 importers with low hidden-token counts, the tool correctly outputs zero candidates.

---

## Prediction model

For a file you haven't analysed yet, estimate extraction value as:

```
predicted_score ≈ (file_tokens × hidden_ratio) × importer_count

typical hidden_ratio by file type:
  implementation (*.ts services, clients, adapters):   60–90%
  type declarations (types.ts, interfaces.ts):         2–10%
  utility/helper files (format.ts, utils.ts):         50–80%
  index/barrel files (index.ts):                       0–20%
```

A file with **1,000 tokens at 70% hidden ratio imported by 5 files** has a predicted score of `700 × 5 = 3,500` — well above the 60-token threshold.

The actual `analyze` command computes this exactly via tiktoken; this rule of thumb lets you prioritise which files to run it on first.

---

## Key finding

Token waste in TypeScript codebases is driven almost entirely by **one structural anti-pattern**: large implementation files with narrow public APIs imported by many consumers. File size alone tells you nothing. The right question to ask of any file is: *"how much of this would a reader actually use?"* — that is the surface/total ratio, and it varies from 2% (a pure type file) to 98%, independent of raw line count.

The tool makes this question answerable at the scale of an entire codebase in one command.
