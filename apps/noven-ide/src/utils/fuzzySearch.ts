import type { WorkspaceTreeNode } from '../types/ide';

export interface FuzzyMatchResult {
  score: number;
  indices: number[];
}

export interface FlatWorkspaceFile {
  path: string;
  relPath: string;
  name: string;
  extension: string | null;
  lockedBy: string | null;
}

const WORD_SEPARATORS = new Set(['/', '\\', '-', '_', '.', ':', ' ']);
const MAX_DP_TARGET_LENGTH = 512;

function isWordBoundary(target: string, index: number): boolean {
  if (index === 0) return true;
  const prev = target[index - 1];
  const curr = target[index];
  if (WORD_SEPARATORS.has(prev)) return true;
  // camelCase / PascalCase transition: previous is lowercase/digit, current is uppercase
  return /[a-z0-9]/.test(prev) && /[A-Z]/.test(curr);
}

function charScore(
  queryChar: string,
  target: string,
  tIdx: number,
  lastSlashIdx: number
): number {
  let score = 10;
  if (tIdx === 0) {
    score += 15;
  } else if (isWordBoundary(target, tIdx)) {
    score += 12;
  }
  if (queryChar === target[tIdx]) {
    score += 2;
  }
  if (lastSlashIdx >= 0 && tIdx > lastSlashIdx) {
    score += 4;
  }
  return score;
}

function greedyFuzzyMatch(
  qRaw: string,
  qLower: string,
  target: string,
  tLower: string,
  lastSlashIdx: number
): FuzzyMatchResult | null {
  const indices: number[] = [];
  let qIdx = 0;
  let score = 0;
  let prevIdx = -1;

  for (let tIdx = 0; tIdx < tLower.length && qIdx < qLower.length; tIdx += 1) {
    if (tLower[tIdx] !== qLower[qIdx]) continue;

    let step = charScore(qRaw[qIdx], target, tIdx, lastSlashIdx);
    if (prevIdx === -1) {
      step -= Math.min(tIdx, 40) * 0.2;
    } else if (tIdx === prevIdx + 1) {
      step += 10;
    } else {
      step -= (tIdx - prevIdx - 1) * 0.5;
    }

    score += step;
    indices.push(tIdx);
    prevIdx = tIdx;
    qIdx += 1;
  }

  if (qIdx !== qLower.length) return null;
  return { score, indices };
}

/**
 * Case-insensitive fuzzy subsequence matcher with boosts for exact matches,
 * prefixes, word boundaries (including camelCase), consecutive characters,
 * and basename matches in file paths.
 *
 * Returns `null` when `query` is not a subsequence of `target`,
 * or `{ score: 0, indices: [] }` when `query` is empty/whitespace.
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatchResult | null {
  const qRaw = query.trim();
  if (qRaw.length === 0) {
    return { score: 0, indices: [] };
  }

  if (qRaw.length > target.length) {
    return null;
  }

  const qLower = qRaw.toLowerCase();
  const tLower = target.toLowerCase();
  const lastSlashIdx = Math.max(target.lastIndexOf('/'), target.lastIndexOf('\\'));

  let result: FuzzyMatchResult | null = null;

  if (target.length > MAX_DP_TARGET_LENGTH) {
    result = greedyFuzzyMatch(qRaw, qLower, target, tLower, lastSlashIdx);
  } else {
    const qLen = qLower.length;
    const tLen = tLower.length;
    const NEG_INF = Number.NEGATIVE_INFINITY;

    const dp: number[][] = Array.from({ length: qLen }, () => new Array<number>(tLen).fill(NEG_INF));
    const prev: number[][] = Array.from({ length: qLen }, () => new Array<number>(tLen).fill(-1));

    // Base row (first query character)
    for (let tIdx = 0; tIdx < tLen; tIdx += 1) {
      if (tLower[tIdx] === qLower[0]) {
        dp[0][tIdx] =
          charScore(qRaw[0], target, tIdx, lastSlashIdx) - Math.min(tIdx, 40) * 0.2;
      }
    }

    // Fill subsequent query rows
    for (let qIdx = 1; qIdx < qLen; qIdx += 1) {
      let bestPrevScore = NEG_INF;
      let bestPrevIdx = -1;

      for (let tIdx = qIdx; tIdx < tLen; tIdx += 1) {
        const candidatePrevIdx = tIdx - 1;
        const candidatePrevScore = dp[qIdx - 1][candidatePrevIdx];
        if (candidatePrevScore > NEG_INF) {
          // Track best non-consecutive predecessor adjusted by gap penalty
          const gapAdjusted = candidatePrevScore + candidatePrevIdx * 0.5;
          const trackedAdjusted =
            bestPrevIdx >= 0 ? bestPrevScore + bestPrevIdx * 0.5 : NEG_INF;
          if (gapAdjusted > trackedAdjusted) {
            bestPrevScore = candidatePrevScore;
            bestPrevIdx = candidatePrevIdx;
          }
        }

        if (tLower[tIdx] !== qLower[qIdx]) continue;

        const base = charScore(qRaw[qIdx], target, tIdx, lastSlashIdx);
        let bestHere = NEG_INF;
        let chosenPrev = -1;

        // Option 1: consecutive match immediately following tIdx - 1
        if (dp[qIdx - 1][tIdx - 1] > NEG_INF) {
          bestHere = dp[qIdx - 1][tIdx - 1] + base + 10;
          chosenPrev = tIdx - 1;
        }

        // Option 2: best earlier predecessor with gap penalty
        if (bestPrevIdx >= 0 && bestPrevIdx !== tIdx - 1) {
          const gap = tIdx - bestPrevIdx - 1;
          const nonConsecScore = bestPrevScore + base - gap * 0.5;
          if (nonConsecScore > bestHere) {
            bestHere = nonConsecScore;
            chosenPrev = bestPrevIdx;
          }
        }

        dp[qIdx][tIdx] = bestHere;
        prev[qIdx][tIdx] = chosenPrev;
      }
    }

    let bestEndScore = NEG_INF;
    let bestEndIdx = -1;
    for (let tIdx = qLen - 1; tIdx < tLen; tIdx += 1) {
      if (dp[qLen - 1][tIdx] > bestEndScore) {
        bestEndScore = dp[qLen - 1][tIdx];
        bestEndIdx = tIdx;
      }
    }

    if (bestEndIdx === -1) {
      return null;
    }

    const indices = new Array<number>(qLen);
    let currIdx = bestEndIdx;
    for (let qIdx = qLen - 1; qIdx >= 0; qIdx -= 1) {
      indices[qIdx] = currIdx;
      currIdx = prev[qIdx][currIdx];
    }

    result = { score: bestEndScore, indices };
  }

  if (!result) return null;

  let finalScore = result.score;
  if (tLower === qLower) {
    finalScore += 80;
  } else if (tLower.startsWith(qLower)) {
    finalScore += 30;
  }

  finalScore -= target.length * 0.05;
  finalScore = Math.max(1, Math.round(finalScore * 100) / 100);

  return { score: finalScore, indices: result.indices };
}

/**
 * Returns the fuzzy match score for `query` against `target`,
 * `0` for an empty query, or `null` when there is no match.
 */
export function fuzzyScore(query: string, target: string): number | null {
  return fuzzyMatch(query, target)?.score ?? null;
}

function extractExtension(name: string): string | null {
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === name.length - 1) return null;
  return name.slice(dotIdx + 1).toLowerCase();
}

/**
 * Flattens a hierarchical `WorkspaceTreeNode[]` tree into a flat list of files.
 */
export function flattenWorkspaceFiles(nodes: readonly WorkspaceTreeNode[]): FlatWorkspaceFile[] {
  const result: FlatWorkspaceFile[] = [];

  const walk = (entries: readonly WorkspaceTreeNode[]) => {
    for (const node of entries) {
      if (node.is_dir) {
        if (node.children?.length) {
          walk(node.children);
        }
        continue;
      }
      result.push({
        path: node.path,
        relPath: node.rel_path,
        name: node.name,
        extension: node.extension ?? extractExtension(node.name),
        lockedBy: node.locked_by ?? null,
      });
    }
  };

  walk(nodes);
  return result;
}

/**
 * Filters and ranks `items` by fuzzy match score against `getText(item)`.
 * Empty queries preserve the original array order.
 */
export function filterAndRankItems<T>(
  query: string,
  items: readonly T[],
  getText: (item: T) => string
): T[] {
  if (!query.trim()) {
    return [...items];
  }

  const scored: Array<{ item: T; score: number; index: number }> = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const score = fuzzyScore(query, getText(item));
    if (score !== null) {
      scored.push({ item, score, index: i });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((entry) => entry.item);
}
