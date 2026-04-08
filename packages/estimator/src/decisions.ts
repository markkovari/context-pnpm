/**
 * Package overhead in tokens: the cost of creating a new workspace package
 * (package.json + index.ts boilerplate). Extraction is only worthwhile when
 * the per-session savings exceed this one-time-per-session overhead.
 */
export const PACKAGE_OVERHEAD_TOKENS = 60

/**
 * Savings per Claude session if a file is extracted into a package.
 * Callers read only the package surface (index.ts exports) instead of the
 * full file implementation.
 *
 * savings = (totalTokens − surfaceTokens) × importerCount
 */
export function savings(
  totalTokens: number,
  surfaceTokens: number,
  importerCount: number
): number {
  return (totalTokens - surfaceTokens) * importerCount
}

/**
 * ADR-008: Extract file f into a package iff savings(f) > PACKAGE_OVERHEAD_TOKENS
 */
export function shouldExtract(
  totalTokens: number,
  surfaceTokens: number,
  importerCount: number
): boolean {
  return savings(totalTokens, surfaceTokens, importerCount) > PACKAGE_OVERHEAD_TOKENS
}

/**
 * ADR-008: Inline a previously extracted package back into consumers iff
 * savings(f) ≤ PACKAGE_OVERHEAD_TOKENS  (extraction no longer pays off)
 */
export function shouldInline(
  totalTokens: number,
  surfaceTokens: number,
  importerCount: number
): boolean {
  return savings(totalTokens, surfaceTokens, importerCount) <= PACKAGE_OVERHEAD_TOKENS
}

/**
 * ADR-008: Merge packages A and B into AB iff the merged savings exceed
 * the sum of separate savings. This naturally encodes the Jaccard importer
 * similarity threshold without a magic number.
 *
 * mergedSavings = (tA + tB − sAB) × |I(A) ∩ I(B)|
 * separateSavings = savings(A) + savings(B)
 *
 * Merge is beneficial when mergedSavings > separateSavings, which also
 * accounts for removing one package overhead (one fewer package.json/index.ts).
 *
 * @param sAB  - surface tokens of the merged package (union of used exports)
 * @param iIntersection - |I(A) ∩ I(B)|: files that import BOTH A and B
 */
export function shouldMerge(
  tA: number,
  sA: number,
  iA: number,
  tB: number,
  sB: number,
  iB: number,
  sAB: number,
  iIntersection: number
): boolean {
  const mergedSavings = savings(tA + tB, sAB, iIntersection)
  const separateSavings = savings(tA, sA, iA) + savings(tB, sB, iB)
  // Merging removes one package, saving one PACKAGE_OVERHEAD on the merged side.
  // We credit that back: merged is better if mergedSavings + O > separateSavings.
  return mergedSavings + PACKAGE_OVERHEAD_TOKENS > separateSavings
}

/**
 * ADR-008: Split package P into PA and PB iff the combined savings of the
 * two smaller packages (minus one extra overhead) exceed the current savings.
 *
 * Note: the greedy pairwise merge/split pass is locally optimal per pair
 * but not globally optimal (that would require solving set cover, NP-hard).
 */
export function shouldSplit(
  tPA: number,
  sPA: number,
  iPA: number,
  tPB: number,
  sPB: number,
  iPB: number,
  savingsP: number
): boolean {
  return savings(tPA, sPA, iPA) + savings(tPB, sPB, iPB) - PACKAGE_OVERHEAD_TOKENS > savingsP
}
