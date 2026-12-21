export type DiffLineKind = 'same' | 'added' | 'removed';

export interface LineDiffEntry {
  kind: DiffLineKind;
  text: string;
  localLine?: number;
  remoteLine?: number;
}

export interface LineDiffResult {
  entries: LineDiffEntry[];
  added: number;
  removed: number;
  unchanged: number;
  truncated: boolean;
}

const MAX_LCS_CELLS = 250_000;

/**
 * Lightweight line-by-line diff comparing local unsaved editor buffer vs remote disk version.
 * Uses LCS for typical notes and falls back to trimmed prefix/suffix diff for very large files.
 */
export function computeLineDiff(localText: string, remoteText: string): LineDiffResult {
  const localLines = localText.replace(/\r\n/g, '\n').split('\n');
  const remoteLines = remoteText.replace(/\r\n/g, '\n').split('\n');

  const n = localLines.length;
  const m = remoteLines.length;

  // Common prefix & suffix trimming keeps diff fast even on large documents
  let prefix = 0;
  while (prefix < n && prefix < m && localLines[prefix] === remoteLines[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < n - prefix &&
    suffix < m - prefix &&
    localLines[n - 1 - suffix] === remoteLines[m - 1 - suffix]
  ) {
    suffix++;
  }

  const entries: LineDiffEntry[] = [];
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  let truncated = false;

  for (let i = 0; i < prefix; i++) {
    entries.push({ kind: 'same', text: localLines[i], localLine: i + 1, remoteLine: i + 1 });
    unchanged++;
  }

  const midA = localLines.slice(prefix, n - suffix);
  const midB = remoteLines.slice(prefix, m - suffix);
  const aLen = midA.length;
  const bLen = midB.length;

  if (aLen === 0 && bLen === 0) {
    // identical middle
  } else if (aLen * bLen <= MAX_LCS_CELLS) {
    const dp: Int32Array[] = Array.from({ length: aLen + 1 }, () => new Int32Array(bLen + 1));
    for (let i = aLen - 1; i >= 0; i--) {
      for (let j = bLen - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < aLen && j < bLen) {
      if (midA[i] === midB[j]) {
        entries.push({
          kind: 'same',
          text: midA[i],
          localLine: prefix + i + 1,
          remoteLine: prefix + j + 1,
        });
        unchanged++;
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        entries.push({ kind: 'removed', text: midA[i], localLine: prefix + i + 1 });
        removed++;
        i++;
      } else {
        entries.push({ kind: 'added', text: midB[j], remoteLine: prefix + j + 1 });
        added++;
        j++;
      }
    }
    while (i < aLen) {
      entries.push({ kind: 'removed', text: midA[i], localLine: prefix + i + 1 });
      removed++;
      i++;
    }
    while (j < bLen) {
      entries.push({ kind: 'added', text: midB[j], remoteLine: prefix + j + 1 });
      added++;
      j++;
    }
  } else {
    truncated = true;
    for (let i = 0; i < aLen; i++) {
      entries.push({ kind: 'removed', text: midA[i], localLine: prefix + i + 1 });
      removed++;
    }
    for (let j = 0; j < bLen; j++) {
      entries.push({ kind: 'added', text: midB[j], remoteLine: prefix + j + 1 });
      added++;
    }
  }

  for (let s = 0; s < suffix; s++) {
    const li = n - suffix + s;
    const ri = m - suffix + s;
    entries.push({ kind: 'same', text: localLines[li], localLine: li + 1, remoteLine: ri + 1 });
    unchanged++;
  }

  return { entries, added, removed, unchanged, truncated };
}
