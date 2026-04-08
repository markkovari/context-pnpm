# Plan: context-pnpm — Token-Optimized pnpm Workspace Extractor

## Context

AI coding assistants (Claude Code, Copilot, etc.) read entire source files to understand context. In large TypeScript codebases, the same implementation files get ingested repeatedly across sessions — even when only a tiny public surface of each file is ever used by callers. This project builds a tool that measures that waste, identifies extraction candidates, and scaffolds pnpm workspace packages with minimal public APIs — reducing the tokens a model needs to consume to understand any given file's dependencies.

The tool lives in this repo (`context-pnpm`) and is itself a pnpm workspace.

---

## Architecture Decisions (ADRs)

### ADR-001: TypeScript only (target and implementation language)
**Decision:** The tool is written in TypeScript and only analyzes TypeScript/JavaScript codebases.
**Rationale:** Deep TS integration (ts-morph, estree, type resolution) provides accurate export/import analysis that is impossible with language-agnostic text parsing. Supporting other languages would require separate parsers with no shared infrastructure.
**Consequences:** Non-TS projects are out of scope. Tool can be published to npm and used via `npx`.

### ADR-002: `@typescript-eslint/typescript-estree` for AST
**Decision:** Use `@typescript-eslint/typescript-estree` (not `ts-morph`) for AST parsing.
**Rationale:** Lower-level, faster, no TypeScript compiler API overhead for the analysis phase. We only need import/export node traversal, not full type resolution. `ts-morph` adds ~200ms cold start per file.
**Consequences:** More traversal code written by hand; rewarded with faster analysis on large codebases.

### ADR-003: `tiktoken` WASM for token counting
**Decision:** Use `tiktoken` with the `cl100k_base` encoding (same as Claude/GPT-4).
**Rationale:** Relative comparisons between files need to be accurate enough to trust. `chars/4` can be 15-25% off for code with identifiers, strings, and punctuation clusters. WASM avoids native binary deps.
**Consequences:** First run initialises WASM (~50ms); cached for the session. Adds `tiktoken` as a runtime dep.

### ADR-004: Dry-run by default, `--apply` to write
**Decision:** All scaffold/rebalance commands print a diff and exit 0 by default. `--apply` flag writes files.
**Rationale:** Extraction rewrites import paths across many files. Irreversible without git. Default-safe prevents accidental large-scale changes.
**Consequences:** Two-step workflow: `analyze` → review → `scaffold --apply`. Fits Claude Code usage where human reviews output before accepting.

### ADR-005: Package naming derived from target project
**Decision:** Scope is derived from the target project's root `package.json` `name` field.
- Unscoped name `my-app` → scope `@my-app`
- Scoped name `@acme/platform` → scope `@acme` (org only, drop package segment)
- Package name = scope + top-level lib directory name: `@my-app/auth`
- Files inside that directory become named exports within the package, not separate packages
- Nested lib-in-lib supported: `@my-app/auth` can depend on `@my-app/utils` via `workspace:*`
**Rationale:** Keeps package names short and meaningful. Groups related files naturally by directory. Avoids explosion of micro-packages.
**Consequences:** The "top-level lib directory" concept needs a configurable root (default: `src/libs`, `src/packages`, `src/modules`, or any directory with 3+ internal importers).

### ADR-006: Vitest for testing
**Decision:** Vitest as the test runner across all workspace packages.
**Rationale:** Native ESM, fast, works well in pnpm workspaces, shares tsconfig. No Jest transform config needed.
**Consequences:** All packages use `vitest` as a dev dependency via workspace root.

### ADR-007: Phased delivery — analysis before mutation
**Decision:** Phases 1–2 (read-only analysis) are shipped and usable independently before Phases 3–5 (mutation).
**Rationale:** Analysis is safe to run on any codebase. Getting the measurement right is the hardest part. Scaffolding on top of correct analysis is straightforward.
**Consequences:** Phase 1 CLI (`analyze`) ships first and is immediately useful. Phases 3+ gate on Phase 1 being stable.

### ADR-008: Rebalancing is mathematically proven, not heuristic
**Decision:** All rebalancing decisions (extract, merge, split, inline) are derived from a single formal model, not configurable thresholds.

**The model:** Let `T(f)` = total tokens, `S(f)` = surface tokens, `I(f)` = importer set, `O` = package overhead (~60 tokens).

- **Extract** file `f` iff: `(T(f) − S(f)) × |I(f)| > O`
- **Inline** (reverse) iff: `(T(f) − S(f)) × |I(f)| ≤ O`
- **Merge** packages A+B iff: `(T(A) + T(B) − S(AB)) × |I(A) ∩ I(B)| > (T(A) − S(A)) × |I(A)| + (T(B) − S(B)) × |I(B)|`
  (Equivalently: merge when Jaccard(I(A), I(B)) exceeds the threshold derived by solving the inequality for actual token counts — no magic number.)
- **Split** package P into PA+PB iff: `savings(PA) + savings(PB) − O > savings(P)`

**Rationale:** Heuristics like "2x growth" or "80% co-import ratio" produce wrong answers when token counts are skewed. The inequality always gives the globally correct answer given current graph state.

**Consequences:** The `estimator` package must expose `shouldExtract()`, `shouldMerge()`, `shouldSplit()`, `shouldInline()` as pure functions taking token/importer data. Phase 5 rebalancing calls these; it makes no policy decisions of its own.

---

## Repo Structure

```
context-pnpm/                        ← this repo, itself a pnpm workspace
├── packages/
│   ├── analyzer/                    ← Phase 1: import graph + AST traversal
│   │   ├── src/
│   │   │   ├── index.ts             ← public API: analyzeProject()
│   │   │   ├── graph.ts             ← directed import graph builder
│   │   │   ├── ast.ts               ← estree import/export extraction
│   │   │   └── tokens.ts            ← tiktoken wrapper
│   │   ├── package.json
│   │   └── tsconfig.json
│   ├── estimator/                   ← Phase 2: savings calculation
│   │   ├── src/
│   │   │   ├── index.ts             ← public API: estimateSavings()
│   │   │   └── scorer.ts            ← extraction value scoring
│   │   ├── package.json
│   │   └── tsconfig.json
│   ├── scaffolder/                  ← Phase 3: file generation + import rewriting
│   │   ├── src/
│   │   │   ├── index.ts             ← public API: scaffold(), rebalance()
│   │   │   ├── generator.ts         ← package.json / index.ts / tsconfig generation
│   │   │   ├── rewriter.ts          ← import path rewriting
│   │   │   └── diff.ts              ← unified diff output
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── cli/                         ← entry point, wires all packages
│       ├── src/
│       │   ├── index.ts             ← bin entry
│       │   ├── commands/
│       │   │   ├── analyze.ts
│       │   │   ├── estimate.ts
│       │   │   ├── scaffold.ts
│       │   │   └── rebalance.ts
│       │   └── format.ts            ← table/JSON/diff output formatting
│       ├── package.json
│       └── tsconfig.json
├── pnpm-workspace.yaml
├── package.json                     ← root: scripts, vitest config
└── tsconfig.base.json
```

---

## Phased Implementation Plan

### Phase 1 — Import Graph + Token Analysis (`analyze` command)

**Goal:** Given a path to a TS project, produce a ranked table of files by extraction value.

**Files to create:**
- `pnpm-workspace.yaml`
- `package.json` (root)
- `tsconfig.base.json`
- `packages/analyzer/` (full package)
- `packages/cli/src/commands/analyze.ts`
- `packages/cli/src/format.ts`
- `packages/cli/src/index.ts`

**Core logic — `packages/analyzer/src/ast.ts`:**
```
parseFile(filePath) → { imports: ImportEdge[], exports: ExportedSymbol[] }
```
Uses `@typescript-eslint/typescript-estree` to walk the AST. Extracts:
- All `import` statements (source + named bindings)
- All `export` declarations (named + re-exports)

**Core logic — `packages/analyzer/src/graph.ts`:**
```
buildGraph(rootDir) → ImportGraph {
  files: Map<filePath, FileNode>
  edges: ImportEdge[]   // A imports B
}
FileNode: { path, tokenCount, exportedSymbols, importedByFiles[] }
```
Resolves relative imports to absolute paths. Ignores `node_modules`.

**Core logic — `packages/analyzer/src/tokens.ts`:**
```
countTokens(source: string): number  // tiktoken cl100k_base
estimateSurfaceTokens(filePath, usedExports): number  // only the exported declarations
```

**Extraction value score** per file:
```
score = (totalTokens - surfaceTokens) × importerCount
```
Higher = more savings potential from extraction.

**CLI output — fully autonomous, ranks everything:**
```
$ npx context-pnpm analyze ./path/to/project

File                          Tokens  Importers  Surface   Score  Extract?
src/api/client.ts               3400          8      210   25520       YES
src/utils/date.ts               1240         12       80   13920       YES
src/helpers/misc.ts              180          2      160      40        no  (overhead > savings)
...

Total: 48 files analysed. 11 worth extracting. 37 not worth extracting.
Run 'estimate' for savings projections, 'scaffold' to generate packages.
```

**Tests (Vitest):**
- `analyzer`: fixture TS project with known import graph, assert correct edges + scores
- `cli`: snapshot test of table output

---

### Phase 2 — Savings Estimation (`estimate` command)

**Goal:** Model the token savings across a full Claude session given a set of extractions.

**Files to create:**
- `packages/estimator/` (full package)
- `packages/cli/src/commands/estimate.ts`

**Core logic — `packages/estimator/src/scorer.ts`:**

Session model: assume each Claude session reads each importer file once, which transitively pulls in the imported file's full content. After extraction, only the package's `index.ts` surface is read instead.

```
perSessionSavings(candidate) =
  (candidateTokens - surfaceTokens) × importerCount

packageOverhead = ~60 tokens  // package.json + index.ts boilerplate

netSavings(candidate) = perSessionSavings - packageOverhead
```

Outputs ranked candidates with break-even analysis: "This package pays for itself after 1 session."

**CLI output:**
```
$ npx context-pnpm estimate ./path/to/project

Candidate               Package Name          Saves/session  Break-even
src/utils/date.ts       @my-app/date             -1,160 tkn   1 session
src/api/client.ts       @my-app/api-client       -3,190 tkn   1 session

Total potential savings: 4,350 tokens/session (~$0.013/session at $3/Mtok)
```

---

### Phase 3 — Package Scaffold (`scaffold` command)

**Goal:** Autonomously identify the highest-value extractions, generate the workspace packages, and rewrite import paths. No candidate input required from the user.

**Files to create:**
- `packages/scaffolder/` (full package)
- `packages/cli/src/commands/scaffold.ts`

**How candidates are selected (automatic):**

The scaffolder calls `estimateSavings()` from the estimator, applies `shouldExtract()` to every file in the graph, ranks by `savings()` descending, and presents the top-N (default: all files where `shouldExtract() === true`) as the recommended extraction set. The user never names a file.

```
$ npx context-pnpm scaffold ./project
# Analyses project, computes savings for every file, shows ranked plan:

Recommended extractions (sorted by token savings):

1. src/api/client.ts  →  @my-app/api-client   saves 3,190 tkn/session
2. src/utils/date.ts  →  @my-app/date          saves 1,160 tkn/session
3. src/auth/tokens.ts →  @my-app/auth          saves  890 tkn/session

Total: 5,240 tokens/session saved across 3 packages.
Files affected: 47 import rewrites.

Run with --apply to execute, or --top N to limit to N packages.
```

Optional `--top N` flag limits to the N highest-value candidates (useful for incremental adoption).
Optional `--min-savings <tokens>` flag filters by minimum per-session savings (e.g. `--min-savings 500`).
No `--candidate` flag — the tool always determines candidates itself.

**Core logic — `packages/scaffolder/src/generator.ts`:**

For each candidate (determined automatically):
1. Determine package name from target project's `package.json` name + top-level lib dir
2. Generate `packages/<name>/package.json`:
   ```json
   { "name": "@my-app/date", "version": "0.0.0", "private": true,
     "exports": { ".": "./src/index.ts" },
     "dependencies": { "@my-app/utils": "workspace:*" }
   }
   ```
3. Generate `packages/<name>/src/index.ts` — re-exports only the symbols actually imported externally
4. Generate `packages/<name>/tsconfig.json` extending `tsconfig.base.json`
5. Update target project's `pnpm-workspace.yaml`

**Core logic — `packages/scaffolder/src/rewriter.ts`:**

For each file that imports a candidate:
- Replace relative path with package name: `../../utils/date` → `@my-app/date`
- Handles named imports, default imports, re-exports

**Core logic — `packages/scaffolder/src/diff.ts`:**

Produces a unified diff of all changes without writing. `--apply` flag triggers actual `fs.writeFile`.

**Nested lib handling:**
- Detect if candidate A imports candidate B → add `workspace:*` dep A→B
- Topological sort of all candidates to scaffold in dependency order

---

### Phase 4 — Verification (`verify` command)

**Goal:** After `--apply`, confirm nothing broke.

**Files to create:**
- `packages/cli/src/commands/verify.ts`

**Logic:**
1. Run `pnpm install` in target project root (picks up new workspace packages)
2. Run `tsc --noEmit` — exits non-zero on broken imports
3. If `package.json` has a `test` script, optionally run it (`--test` flag)
4. Report: green if clean, list errors if not

No new package needed — `cli` shells out to pnpm/tsc directly.

---

### Phase 5 — Rebalancing (`rebalance` command)

**Goal:** Re-analyse an already-extracted workspace and produce a mathematically optimal set of package boundary changes.

**Files to create:**
- `packages/cli/src/commands/rebalance.ts`
- `packages/estimator/src/decisions.ts` — pure decision functions

**Core logic — `packages/estimator/src/decisions.ts`:**

```ts
const O = 60 // package overhead tokens (package.json + index.ts boilerplate)

function savings(tokenTotal: number, surfaceTokens: number, importerCount: number): number {
  return (tokenTotal - surfaceTokens) * importerCount
}

// Extract a plain file into a package?
function shouldExtract(T: number, S: number, importers: number): boolean {
  return savings(T, S, importers) > O
}

// Inline a previously extracted package back into consumers?
function shouldInline(T: number, S: number, importers: number): boolean {
  return savings(T, S, importers) <= O
}

// Merge packages A and B into AB?
// iIntersection = |I(A) ∩ I(B)|, sAB = surface of merged public API
function shouldMerge(
  tA: number, sA: number, iA: number,
  tB: number, sB: number, iB: number,
  sAB: number, iIntersection: number
): boolean {
  const mergedSavings = savings(tA + tB, sAB, iIntersection)
  const separateSavings = savings(tA, sA, iA) + savings(tB, sB, iB)
  return mergedSavings > separateSavings
}

// Split package P into PA and PB?
function shouldSplit(
  tPA: number, sPA: number, iPA: number,
  tPB: number, sPB: number, iPB: number,
  savingsP: number
): boolean {
  return savings(tPA, sPA, iPA) + savings(tPB, sPB, iPB) - O > savingsP
}
```

**Rebalancing pass algorithm:**
1. Re-run import graph analysis on current workspace state
2. For each existing extracted package: evaluate `shouldInline()` — if true, mark for inlining
3. For each pair of remaining packages: evaluate `shouldMerge()` — collect all beneficial merges
4. Apply merges greedily in descending benefit order (prevents double-counting)
5. For each remaining package (post-merge): evaluate `shouldSplit()` by testing all bipartitions of its exported symbols by importer set
6. For each unextracted file: evaluate `shouldExtract()` — new extraction opportunities
7. Output: sorted list of `INLINE`, `MERGE`, `SPLIT`, `EXTRACT` actions with token impact per action

**Output:**
```
$ npx context-pnpm rebalance ./project

Action   Package(s)                    Token impact
INLINE   @my-app/tiny-helper              +40 tkn  (no longer worth a package)
MERGE    @my-app/auth + @my-app/session   -2,100 tkn/session
SPLIT    @my-app/utils → core + format    -890 tkn/session
EXTRACT  src/new/feature.ts              -1,240 tkn/session

Net change: -4,190 tokens/session

Run with --apply to execute.
```

**Proof of correctness:** Each decision function is a direct evaluation of the token-savings inequality from ADR-008. No threshold parameters. Given accurate `T`, `S`, and `I` values from the analyzer, each decision is globally optimal for that file/package in isolation. The greedy merge pass is not globally optimal for the full set (that would be NP-hard via set cover), but is locally optimal per pair — documented as such.

---

## Key Dependencies

| Package | Used in | Purpose |
|---|---|---|
| `@typescript-eslint/typescript-estree` | analyzer | AST parsing |
| `tiktoken` | analyzer | Token counting (WASM cl100k) |
| `glob` | analyzer | File discovery |
| `vitest` | all (dev) | Tests |
| `typescript` | all (peer) | Type checking |

No CLI framework — plain `process.argv` parsing in `cli/src/index.ts` to keep the binary minimal.

---

## Verification Approach

- Phase 1: Run `analyze` against this repo itself once Phase 1 is built — it should produce a valid (empty or minimal) report since the repo starts fresh.
- Phase 2: Run `estimate` against a real mid-size TS project (e.g. pointed at another repo on disk) and validate numbers make sense.
- Phase 3: Run `scaffold --apply` on a fixture project in `packages/scaffolder/fixtures/`, then run `tsc --noEmit` on the fixture to confirm correctness.
- Phase 4: `verify` is self-validating — it runs tsc.
- Phase 5: Requires a fixture workspace that has already been scaffolded, then mutated to simulate code growth.
