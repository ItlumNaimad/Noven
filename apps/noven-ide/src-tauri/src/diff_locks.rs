use noven_core::{locks, paths, LockEntry};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ThreeWayDiffLine {
    pub line_number: usize,
    /// One of: "unchanged" | "sqlite_only" | "disk_only" | "conflict"
    pub kind: String,
    pub base_line: Option<String>,
    pub sqlite_line: Option<String>,
    pub disk_line: Option<String>,
    pub merged_line: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ThreeWayDiffResult {
    pub lines: Vec<ThreeWayDiffLine>,
    pub auto_merged: String,
    pub has_conflicts: bool,
    pub line_ending: String,
}

pub fn acquire_ide_lock_impl(
    resource: &str,
    ttl_seconds: Option<u64>,
) -> Result<LockEntry, String> {
    locks::acquire_lock(resource, "noven_ide", ttl_seconds, true)
}

fn normalize_lock_resource(raw: &str) -> String {
    let norm = raw
        .trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_end_matches('/')
        .to_string();
    #[cfg(windows)]
    {
        norm.to_ascii_lowercase()
    }
    #[cfg(not(windows))]
    {
        norm
    }
}

fn is_lock_file_path(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|s| s.to_str()),
        Some("json") | Some("lock")
    )
}

pub fn release_ide_lock_impl(resource: &str, force: bool) -> Result<bool, String> {
    let mut removed = locks::release_lock(resource, Some("noven_ide"), force)?;

    if force && !removed {
        let target_norm = normalize_lock_resource(resource);
        for locks_dir in paths::get_locks_dirs() {
            if !locks_dir.exists() {
                continue;
            }
            if let Ok(entries) = fs::read_dir(&locks_dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if !is_lock_file_path(&path) {
                        continue;
                    }
                    if let Ok(content) = fs::read_to_string(&path) {
                        if let Ok(lock) = serde_json::from_str::<LockEntry>(&content) {
                            let lock_norm = normalize_lock_resource(&lock.resource);
                            if !target_norm.is_empty()
                                && lock_norm == target_norm
                                && fs::remove_file(&path).is_ok()
                            {
                                removed = true;
                            }
                        }
                    }
                }
            }
        }
    }

    Ok(removed)
}

fn detect_target_line_ending(base: &str, disk_agent: &str) -> String {
    if disk_agent.contains("\r\n") || base.contains("\r\n") {
        "\r\n".to_string()
    } else {
        "\n".to_string()
    }
}

fn split_normalized_lines(input: &str) -> Vec<String> {
    let normalized = input.replace("\r\n", "\n").replace('\r', "\n");
    if normalized.is_empty() {
        return Vec::new();
    }
    normalized.lines().map(ToString::to_string).collect()
}

/// Computes LCS index pairs `(a_idx, b_idx)` between `a` and `b`.
/// Uses common prefix/suffix trimming and falls back to a linear-time unique-line
/// anchor pass if the remaining DP table would exceed budget.
fn compute_lcs_pairs(a: &[String], b: &[String]) -> Vec<(usize, usize)> {
    let mut prefix = 0usize;
    let min_len = a.len().min(b.len());
    while prefix < min_len && a[prefix] == b[prefix] {
        prefix += 1;
    }

    let mut suffix = 0usize;
    while suffix < (min_len - prefix)
        && a[a.len() - 1 - suffix] == b[b.len() - 1 - suffix]
    {
        suffix += 1;
    }

    let mut pairs = Vec::with_capacity(prefix + suffix + 16);
    for i in 0..prefix {
        pairs.push((i, i));
    }

    let a_mid = &a[prefix..a.len() - suffix];
    let b_mid = &b[prefix..b.len() - suffix];
    let m = a_mid.len();
    let n = b_mid.len();

    if m > 0 && n > 0 {
        const MAX_DP_CELLS: usize = 2_000_000;
        if m.saturating_mul(n) <= MAX_DP_CELLS {
            let stride = n + 1;
            let mut dp = vec![0u32; (m + 1) * stride];

            for i in (0..m).rev() {
                for j in (0..n).rev() {
                    dp[i * stride + j] = if a_mid[i] == b_mid[j] {
                        dp[(i + 1) * stride + (j + 1)] + 1
                    } else {
                        dp[(i + 1) * stride + j].max(dp[i * stride + (j + 1)])
                    };
                }
            }

            let mut i = 0usize;
            let mut j = 0usize;
            while i < m && j < n {
                if a_mid[i] == b_mid[j] {
                    pairs.push((prefix + i, prefix + j));
                    i += 1;
                    j += 1;
                } else if dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)] {
                    i += 1;
                } else {
                    j += 1;
                }
            }
        } else {
            // Greedy increasing match for huge files exceeding DP memory budget.
            let mut b_positions: HashMap<&str, Vec<usize>> = HashMap::new();
            for (j, line) in b_mid.iter().enumerate() {
                b_positions.entry(line.as_str()).or_default().push(j);
            }
            let mut min_j = 0usize;
            for (i, line) in a_mid.iter().enumerate() {
                if let Some(positions) = b_positions.get(line.as_str()) {
                    if let Some(&j) = positions.iter().find(|&&pos| pos >= min_j) {
                        pairs.push((prefix + i, prefix + j));
                        min_j = j + 1;
                    }
                }
            }
        }
    }

    for k in 0..suffix {
        let ai = a.len() - suffix + k;
        let bi = b.len() - suffix + k;
        pairs.push((ai, bi));
    }

    pairs
}

pub fn compute_three_way_diff_impl(
    base: &str,
    sqlite_truth: &str,
    disk_agent: &str,
) -> ThreeWayDiffResult {
    let line_ending = detect_target_line_ending(base, disk_agent);
    let base_lines = split_normalized_lines(base);
    let sqlite_lines = split_normalized_lines(sqlite_truth);
    let disk_lines = split_normalized_lines(disk_agent);

    let lcs_sqlite = compute_lcs_pairs(&base_lines, &sqlite_lines);
    let lcs_disk = compute_lcs_pairs(&base_lines, &disk_lines);

    let mut disk_by_base: HashMap<usize, usize> = HashMap::with_capacity(lcs_disk.len());
    for (b_idx, d_idx) in lcs_disk {
        disk_by_base.insert(b_idx, d_idx);
    }

    // Anchors `(base_idx, sqlite_idx, disk_idx)` where all 3 share the exact line in order.
    let mut anchors: Vec<(usize, usize, usize)> = Vec::new();
    for (b_idx, s_idx) in lcs_sqlite {
        if let Some(&d_idx) = disk_by_base.get(&b_idx) {
            anchors.push((b_idx, s_idx, d_idx));
        }
    }

    let mut result_lines: Vec<ThreeWayDiffLine> = Vec::new();
    let mut merged_lines: Vec<String> = Vec::new();
    let mut has_conflicts = false;
    let mut next_line_no = 1usize;

    let mut b_cursor = 0usize;
    let mut s_cursor = 0usize;
    let mut d_cursor = 0usize;

    // Sentinel end anchor after all regions.
    let total_b = base_lines.len();
    let total_s = sqlite_lines.len();
    let total_d = disk_lines.len();

    for step in 0..=anchors.len() {
        let (b_end, s_end, d_end, is_anchor) = if step < anchors.len() {
            let (bi, si, di) = anchors[step];
            (bi, si, di, true)
        } else {
            (total_b, total_s, total_d, false)
        };

        let b_hunk = &base_lines[b_cursor..b_end];
        let s_hunk = &sqlite_lines[s_cursor..s_end];
        let d_hunk = &disk_lines[d_cursor..d_end];

        if !(b_hunk.is_empty() && s_hunk.is_empty() && d_hunk.is_empty()) {
            if s_hunk == d_hunk {
                let max_len = b_hunk.len().max(s_hunk.len());
                for i in 0..max_len {
                    let s_val = s_hunk.get(i).cloned();
                    if let Some(ref line) = s_val {
                        merged_lines.push(line.clone());
                    }
                    result_lines.push(ThreeWayDiffLine {
                        line_number: next_line_no,
                        kind: "unchanged".to_string(),
                        base_line: b_hunk.get(i).cloned(),
                        sqlite_line: s_val.clone(),
                        disk_line: d_hunk.get(i).cloned(),
                        merged_line: s_val,
                    });
                    next_line_no += 1;
                }
            } else if s_hunk == b_hunk {
                // Only disk/agent changed.
                let max_len = b_hunk.len().max(d_hunk.len());
                for i in 0..max_len {
                    let d_val = d_hunk.get(i).cloned();
                    if let Some(ref line) = d_val {
                        merged_lines.push(line.clone());
                    }
                    result_lines.push(ThreeWayDiffLine {
                        line_number: next_line_no,
                        kind: "disk_only".to_string(),
                        base_line: b_hunk.get(i).cloned(),
                        sqlite_line: s_hunk.get(i).cloned(),
                        disk_line: d_val.clone(),
                        merged_line: d_val,
                    });
                    next_line_no += 1;
                }
            } else if d_hunk == b_hunk {
                // Only SQLite changed.
                let max_len = b_hunk.len().max(s_hunk.len());
                for i in 0..max_len {
                    let s_val = s_hunk.get(i).cloned();
                    if let Some(ref line) = s_val {
                        merged_lines.push(line.clone());
                    }
                    result_lines.push(ThreeWayDiffLine {
                        line_number: next_line_no,
                        kind: "sqlite_only".to_string(),
                        base_line: b_hunk.get(i).cloned(),
                        sqlite_line: s_val.clone(),
                        disk_line: d_hunk.get(i).cloned(),
                        merged_line: s_val,
                    });
                    next_line_no += 1;
                }
            } else {
                // Both changed differently relative to base -> conflict.
                has_conflicts = true;
                let max_len = b_hunk.len().max(s_hunk.len()).max(d_hunk.len());
                for i in 0..max_len {
                    result_lines.push(ThreeWayDiffLine {
                        line_number: next_line_no,
                        kind: "conflict".to_string(),
                        base_line: b_hunk.get(i).cloned(),
                        sqlite_line: s_hunk.get(i).cloned(),
                        disk_line: d_hunk.get(i).cloned(),
                        merged_line: None,
                    });
                    next_line_no += 1;
                }

                merged_lines.push("<<<<<<< SQLite Truth (Noven App)".to_string());
                merged_lines.extend(s_hunk.iter().cloned());
                merged_lines.push("=======".to_string());
                merged_lines.extend(d_hunk.iter().cloned());
                merged_lines.push(">>>>>>> Disk / Agent".to_string());
            }
        }

        if is_anchor {
            let line = base_lines[b_end].clone();
            merged_lines.push(line.clone());
            result_lines.push(ThreeWayDiffLine {
                line_number: next_line_no,
                kind: "unchanged".to_string(),
                base_line: Some(line.clone()),
                sqlite_line: Some(line.clone()),
                disk_line: Some(line.clone()),
                merged_line: Some(line),
            });
            next_line_no += 1;

            b_cursor = b_end + 1;
            s_cursor = s_end + 1;
            d_cursor = d_end + 1;
        }
    }

    let mut auto_merged = if merged_lines.is_empty() {
        String::new()
    } else {
        let mut out = merged_lines.join(&line_ending);
        if base.ends_with('\n') || sqlite_truth.ends_with('\n') || disk_agent.ends_with('\n') {
            out.push_str(&line_ending);
        }
        out
    };

    if auto_merged.is_empty() && !merged_lines.is_empty() {
        auto_merged = merged_lines.join(&line_ending);
    }

    ThreeWayDiffResult {
        lines: result_lines,
        auto_merged,
        has_conflicts,
        line_ending,
    }
}

#[cfg(test)]
pub(crate) fn shared_locks_env_mutex() -> &'static std::sync::Mutex<()> {
    use std::sync::{Mutex, OnceLock};
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use uuid::Uuid;

    struct EnvRestore {
        key: &'static str,
        prev: Option<std::ffi::OsString>,
    }

    impl EnvRestore {
        fn set(key: &'static str, val: &Path) -> Self {
            let prev = std::env::var_os(key);
            std::env::set_var(key, val);
            Self { key, prev }
        }
    }

    impl Drop for EnvRestore {
        fn drop(&mut self) {
            if let Some(ref prev) = self.prev {
                std::env::set_var(self.key, prev);
            } else {
                std::env::remove_var(self.key);
            }
        }
    }

    fn make_temp_locks_dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("noven_diff_locks_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_three_way_diff_clean_merge_non_overlapping_changes() {
        let base = "line 1\nline 2\nline 3\nline 4\n";
        let sqlite = "line 1\nline 2 (sqlite edit)\nline 3\nline 4\n";
        let disk = "line 1\nline 2\nline 3\nline 4\nline 5 (agent added)\n";

        let diff = compute_three_way_diff_impl(base, sqlite, disk);
        assert!(!diff.has_conflicts);
        assert_eq!(diff.line_ending, "\n");
        assert_eq!(
            diff.auto_merged,
            "line 1\nline 2 (sqlite edit)\nline 3\nline 4\nline 5 (agent added)\n"
        );
        assert!(diff.lines.iter().any(|l| l.kind == "sqlite_only"));
        assert!(diff.lines.iter().any(|l| l.kind == "disk_only"));
    }

    #[test]
    fn test_three_way_diff_detects_overlapping_conflict() {
        let base = "alpha\nbeta\ngamma\n";
        let sqlite = "alpha\nbeta from sqlite\ngamma\n";
        let disk = "alpha\nbeta from disk agent\ngamma\n";

        let diff = compute_three_way_diff_impl(base, sqlite, disk);
        assert!(diff.has_conflicts);
        assert!(diff.lines.iter().any(|l| l.kind == "conflict"));
        assert!(diff.auto_merged.contains("<<<<<<< SQLite Truth (Noven App)"));
        assert!(diff.auto_merged.contains("beta from sqlite"));
        assert!(diff.auto_merged.contains("beta from disk agent"));
        assert!(diff.auto_merged.contains(">>>>>>> Disk / Agent"));
    }

    #[test]
    fn test_three_way_diff_normalizes_crlf_vs_lf_without_false_conflicts() {
        let base = "one\ntwo\nthree\n";
        let sqlite = "one\ntwo\nthree\n";
        let disk = "one\r\ntwo\r\nthree\r\n";

        let diff = compute_three_way_diff_impl(base, sqlite, disk);
        assert!(!diff.has_conflicts);
        assert_eq!(diff.line_ending, "\r\n");
        assert!(diff.lines.iter().all(|l| l.kind == "unchanged"));
        assert_eq!(diff.auto_merged, "one\r\ntwo\r\nthree\r\n");
    }

    #[test]
    fn test_acquire_and_release_ide_lock_including_force_unlock() {
        let _guard = shared_locks_env_mutex().lock().unwrap();
        let locks_dir = make_temp_locks_dir();
        let _env = EnvRestore::set("NOVEN_LOCKS_DIR", &locks_dir);

        let resource = "apps/noven-ide/src/App.tsx";

        // Acquire IDE lock.
        let lock = acquire_ide_lock_impl(resource, Some(600)).unwrap();
        assert_eq!(lock.locked_by, "noven_ide");
        assert_eq!(lock.resource, resource);

        // Release own IDE lock cleanly without force.
        assert!(release_ide_lock_impl(resource, false).unwrap());
        assert!(locks::get_lock(resource).is_none());

        // Another agent acquires a lock.
        locks::acquire_lock(resource, "kimi", Some(600), true).unwrap();
        assert!(locks::get_lock(resource).is_some());

        // Non-forced release by noven_ide must be rejected.
        assert!(release_ide_lock_impl(resource, false).is_err());
        assert!(locks::get_lock(resource).is_some());

        // Forced release by noven_ide removes the agent's lock.
        assert!(release_ide_lock_impl(resource, true).unwrap());
        assert!(locks::get_lock(resource).is_none());

        let _ = fs::remove_dir_all(&locks_dir);
    }
}
