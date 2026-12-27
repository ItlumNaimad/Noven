use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

const SKIP_DIRS: &[&str] = &[".git", "node_modules", "target", "dist"];
const DEFAULT_MAX_RESULTS: usize = 200;
const MAX_SEARCH_FILE_BYTES: u64 = 1_048_576; // 1 MiB

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WorkspaceSearchHit {
    pub file_path: String,
    pub rel_path: String,
    pub line: usize,
    pub col: usize,
    pub line_text: String,
    pub match_len: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WorkspaceSearchResult {
    pub hits: Vec<WorkspaceSearchHit>,
    pub files_scanned: usize,
    pub truncated: bool,
}

fn should_skip_dir_name(name: &str) -> bool {
    SKIP_DIRS.iter().any(|skip| name.eq_ignore_ascii_case(skip))
}

fn normalize_rel_path(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
        .trim_start_matches("./")
        .to_string()
}

fn parse_extension_filter(extension_filter: Option<&str>) -> Vec<String> {
    let Some(raw) = extension_filter else {
        return Vec::new();
    };
    raw.split(',')
        .map(|part| part.trim().trim_start_matches('.').to_ascii_lowercase())
        .filter(|ext| !ext.is_empty())
        .collect()
}

fn matches_extension_filter(path: &Path, allowed: &[String]) -> bool {
    if allowed.is_empty() {
        return true;
    }
    let Some(ext) = path.extension().and_then(|s| s.to_str()) else {
        return false;
    };
    let lower = ext.to_ascii_lowercase();
    allowed.iter().any(|candidate| candidate == &lower)
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

fn has_word_boundaries(line: &str, byte_start: usize, byte_end: usize) -> bool {
    let left_ok = line[..byte_start]
        .chars()
        .next_back()
        .map(|c| !is_word_char(c))
        .unwrap_or(true);
    let right_ok = line[byte_end..]
        .chars()
        .next()
        .map(|c| !is_word_char(c))
        .unwrap_or(true);
    left_ok && right_ok
}

fn find_line_matches(
    line: &str,
    query: &str,
    query_lower: &str,
    case_sensitive: bool,
    whole_word: bool,
) -> Vec<(usize, usize, usize)> {
    let mut matches = Vec::new();
    if query.is_empty() || line.is_empty() {
        return matches;
    }

    if case_sensitive {
        let query_chars = query.chars().count();
        let mut search_from = 0;
        while search_from <= line.len() {
            let Some(rel_idx) = line[search_from..].find(query) else {
                break;
            };
            let byte_start = search_from + rel_idx;
            let byte_end = byte_start + query.len();
            if !whole_word || has_word_boundaries(line, byte_start, byte_end) {
                let col = line[..byte_start].chars().count() + 1;
                matches.push((col, query_chars, byte_end));
                search_from = byte_end;
            } else if let Some(ch) = line[byte_start..].chars().next() {
                search_from = byte_start + ch.len_utf8();
            } else {
                break;
            }
        }
        return matches;
    }

    // Fast path for ASCII-only case-insensitive search (1:1 byte and char mapping).
    if line.is_ascii() && query_lower.is_ascii() {
        let haystack = line.to_ascii_lowercase();
        let needle = query_lower.as_bytes();
        let mut search_from = 0;
        while search_from + needle.len() <= haystack.len() {
            let Some(rel_idx) = haystack[search_from..].find(query_lower) else {
                break;
            };
            let byte_start = search_from + rel_idx;
            let byte_end = byte_start + needle.len();
            if !whole_word || has_word_boundaries(line, byte_start, byte_end) {
                matches.push((byte_start + 1, needle.len(), byte_end));
                search_from = byte_end;
            } else {
                search_from = byte_start + 1;
            }
        }
        return matches;
    }

    // Unicode case-insensitive search preserving exact original byte & char offsets.
    let mut lowered = String::with_capacity(line.len());
    let mut char_byte_starts: Vec<usize> = Vec::new();
    let mut orig_char_indices: Vec<usize> = Vec::new();
    for (char_idx, (byte_idx, ch)) in line.char_indices().enumerate() {
        for lc in ch.to_lowercase() {
            char_byte_starts.push(byte_idx);
            orig_char_indices.push(char_idx);
            lowered.push(lc);
        }
    }

    let mut lowered_byte_to_pos: Vec<(usize, usize)> = Vec::new();
    for (pos_idx, (lb, _)) in lowered.char_indices().enumerate() {
        lowered_byte_to_pos.push((lb, pos_idx));
    }

    let lowered_end = lowered.len();
    let mut search_from = 0;
    while search_from <= lowered_end {
        let Some(rel_idx) = lowered[search_from..].find(query_lower) else {
            break;
        };
        let lb_start = search_from + rel_idx;
        let lb_end = lb_start + query_lower.len();

        let Ok(start_pos) = lowered_byte_to_pos.binary_search_by_key(&lb_start, |&(b, _)| b) else {
            search_from = lb_end.max(search_from + 1);
            continue;
        };
        let end_pos = lowered_byte_to_pos
            .binary_search_by_key(&lb_end, |&(b, _)| b)
            .unwrap_or(lowered_byte_to_pos.len());

        let orig_start = char_byte_starts[start_pos];
        let orig_end = if end_pos < char_byte_starts.len() {
            char_byte_starts[end_pos]
        } else {
            line.len()
        };

        if !whole_word || has_word_boundaries(line, orig_start, orig_end) {
            let start_char = orig_char_indices[start_pos];
            let end_char = if end_pos < orig_char_indices.len() {
                orig_char_indices[end_pos]
            } else {
                line.chars().count()
            };
            matches.push((start_char + 1, (end_char - start_char).max(1), orig_end));
            search_from = lb_end;
        } else if let Some(ch) = lowered[lb_start..].chars().next() {
            search_from = lb_start + ch.len_utf8();
        } else {
            break;
        }
    }

    matches
}

struct SearchContext<'a> {
    root: &'a Path,
    query: &'a str,
    query_lower: String,
    case_sensitive: bool,
    whole_word: bool,
    allowed_exts: Vec<String>,
    max_results: usize,
    hits: Vec<WorkspaceSearchHit>,
    files_scanned: usize,
    truncated: bool,
    visited_dirs: HashSet<PathBuf>,
}

fn search_recursive(dir: &Path, ctx: &mut SearchContext<'_>) -> Result<(), String> {
    if ctx.truncated {
        return Ok(());
    }

    if let Ok(canon) = fs::canonicalize(dir) {
        if !ctx.visited_dirs.insert(canon) {
            return Ok(());
        }
    }

    let entries = fs::read_dir(dir)
        .map_err(|e| format!("Failed to read directory '{}': {e}", dir.display()))?;

    let mut sorted_entries: Vec<_> = entries.flatten().collect();
    sorted_entries.sort_by_key(|e| e.file_name());

    for entry in sorted_entries {
        if ctx.truncated {
            return Ok(());
        }

        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }

        let name = entry.file_name().to_string_lossy().into_owned();
        if file_type.is_dir() {
            if !should_skip_dir_name(&name) {
                search_recursive(&path, ctx)?;
            }
            continue;
        }

        if !file_type.is_file() || !matches_extension_filter(&path, &ctx.allowed_exts) {
            continue;
        }

        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.len() > MAX_SEARCH_FILE_BYTES {
            continue;
        }

        let Ok(bytes) = fs::read(&path) else {
            continue;
        };
        if bytes.contains(&0) {
            continue;
        }
        let Ok(text) = std::str::from_utf8(&bytes) else {
            continue;
        };

        ctx.files_scanned += 1;
        let file_path = path.to_string_lossy().replace('\\', "/");
        let rel_path = normalize_rel_path(ctx.root, &path);

        for (line_idx, line) in text.lines().enumerate() {
            let line_matches = find_line_matches(
                line,
                ctx.query,
                &ctx.query_lower,
                ctx.case_sensitive,
                ctx.whole_word,
            );
            for (col, match_len, _) in line_matches {
                if ctx.hits.len() >= ctx.max_results {
                    ctx.truncated = true;
                    return Ok(());
                }
                ctx.hits.push(WorkspaceSearchHit {
                    file_path: file_path.clone(),
                    rel_path: rel_path.clone(),
                    line: line_idx + 1,
                    col,
                    line_text: line.to_string(),
                    match_len,
                });
            }
        }
    }

    Ok(())
}

pub fn search_workspace_files_impl(
    root_path: &str,
    query: &str,
    case_sensitive: bool,
    whole_word: bool,
    extension_filter: Option<&str>,
    max_results: Option<usize>,
) -> Result<WorkspaceSearchResult, String> {
    let root = Path::new(root_path);
    if !root.exists() {
        return Err(format!("Workspace path does not exist: '{root_path}'"));
    }
    if !root.is_dir() {
        return Err(format!("Workspace path is not a directory: '{root_path}'"));
    }

    let limit = max_results.unwrap_or(DEFAULT_MAX_RESULTS);
    if query.is_empty() || limit == 0 {
        return Ok(WorkspaceSearchResult {
            hits: Vec::new(),
            files_scanned: 0,
            truncated: false,
        });
    }

    let mut ctx = SearchContext {
        root,
        query,
        query_lower: if case_sensitive {
            String::new()
        } else {
            query.to_lowercase()
        },
        case_sensitive,
        whole_word,
        allowed_exts: parse_extension_filter(extension_filter),
        max_results: limit,
        hits: Vec::new(),
        files_scanned: 0,
        truncated: false,
        visited_dirs: HashSet::new(),
    };

    search_recursive(root, &mut ctx)?;

    Ok(WorkspaceSearchResult {
        hits: ctx.hits,
        files_scanned: ctx.files_scanned,
        truncated: ctx.truncated,
    })
}

#[tauri::command]
pub async fn search_workspace_files(
    root_path: String,
    query: String,
    case_sensitive: Option<bool>,
    whole_word: Option<bool>,
    extension_filter: Option<String>,
    max_results: Option<usize>,
) -> Result<WorkspaceSearchResult, String> {
    let cs = case_sensitive.unwrap_or(false);
    let ww = whole_word.unwrap_or(false);
    tokio::task::spawn_blocking(move || {
        search_workspace_files_impl(
            &root_path,
            &query,
            cs,
            ww,
            extension_filter.as_deref(),
            max_results,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    struct TempWorkspace(PathBuf);

    impl TempWorkspace {
        fn new(label: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("noven_search_{label}_{}", Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }

        fn write(&self, rel: &str, content: &str) {
            let full = self.0.join(rel);
            if let Some(parent) = full.parent() {
                fs::create_dir_all(parent).unwrap();
            }
            fs::write(full, content).unwrap();
        }

        fn write_bytes(&self, rel: &str, bytes: &[u8]) {
            let full = self.0.join(rel);
            if let Some(parent) = full.parent() {
                fs::create_dir_all(parent).unwrap();
            }
            fs::write(full, bytes).unwrap();
        }

        fn path_str(&self) -> String {
            self.0.to_string_lossy().replace('\\', "/")
        }
    }

    impl Drop for TempWorkspace {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn test_search_case_sensitive_and_insensitive() {
        let ws = TempWorkspace::new("case");
        ws.write("src/lib.rs", "fn Alpha() {}\nfn alpha() {}\n");

        let insensitive =
            search_workspace_files_impl(&ws.path_str(), "alpha", false, false, None, None).unwrap();
        assert_eq!(insensitive.hits.len(), 2);
        assert_eq!(insensitive.files_scanned, 1);
        assert!(!insensitive.truncated);
        assert_eq!(insensitive.hits[0].line, 1);
        assert_eq!(insensitive.hits[0].col, 4);
        assert_eq!(insensitive.hits[0].match_len, 5);

        let sensitive =
            search_workspace_files_impl(&ws.path_str(), "alpha", true, false, None, None).unwrap();
        assert_eq!(sensitive.hits.len(), 1);
        assert_eq!(sensitive.hits[0].line, 2);
        assert_eq!(sensitive.hits[0].rel_path, "src/lib.rs");
    }

    #[test]
    fn test_search_whole_word_boundary() {
        let ws = TempWorkspace::new("word");
        ws.write(
            "main.rs",
            "let foo = 1;\nlet foobar = 2;\nlet my_foo = 3;\nbar(foo);\n",
        );

        let hits =
            search_workspace_files_impl(&ws.path_str(), "foo", true, true, None, None).unwrap();
        assert_eq!(hits.hits.len(), 2);
        assert_eq!(hits.hits[0].line, 1);
        assert_eq!(hits.hits[0].col, 5);
        assert_eq!(hits.hits[1].line, 4);
        assert_eq!(hits.hits[1].col, 5);
    }

    #[test]
    fn test_search_extension_filter() {
        let ws = TempWorkspace::new("ext");
        ws.write("a.rs", "needle here\n");
        ws.write("b.ts", "needle here\n");
        ws.write("c.md", "needle here\n");
        ws.write("noext", "needle here\n");

        let rs_only =
            search_workspace_files_impl(&ws.path_str(), "needle", false, false, Some(".RS"), None)
                .unwrap();
        assert_eq!(rs_only.hits.len(), 1);
        assert_eq!(rs_only.hits[0].rel_path, "a.rs");

        let multi = search_workspace_files_impl(
            &ws.path_str(),
            "needle",
            false,
            false,
            Some("rs, ts"),
            None,
        )
        .unwrap();
        assert_eq!(multi.hits.len(), 2);
        assert_eq!(multi.files_scanned, 2);
    }

    #[test]
    fn test_search_skips_binary_and_ignored_dirs() {
        let ws = TempWorkspace::new("skip");
        ws.write("src/ok.txt", "target_token\n");
        ws.write(".git/config", "target_token\n");
        ws.write("node_modules/pkg/index.js", "target_token\n");
        ws.write("target/debug/out.txt", "target_token\n");
        ws.write("dist/bundle.js", "target_token\n");
        ws.write_bytes("src/binary.bin", b"target_token\0\x01\x02");

        let result =
            search_workspace_files_impl(&ws.path_str(), "target_token", false, false, None, None)
                .unwrap();
        assert_eq!(result.files_scanned, 1);
        assert_eq!(result.hits.len(), 1);
        assert_eq!(result.hits[0].rel_path, "src/ok.txt");
    }

    #[test]
    fn test_search_truncation_respects_max_results() {
        let ws = TempWorkspace::new("trunc");
        ws.write("a.txt", "hit\nhit\nhit\n");

        let exact =
            search_workspace_files_impl(&ws.path_str(), "hit", false, false, None, Some(3))
                .unwrap();
        assert_eq!(exact.hits.len(), 3);
        assert!(!exact.truncated);

        let capped =
            search_workspace_files_impl(&ws.path_str(), "hit", false, false, None, Some(2))
                .unwrap();
        assert_eq!(capped.hits.len(), 2);
        assert!(capped.truncated);
    }

    #[test]
    fn test_search_empty_query_and_unicode_insensitive() {
        let ws = TempWorkspace::new("unicode");
        ws.write("note.nvt", "Głośne echo w jaskini\n");

        let empty =
            search_workspace_files_impl(&ws.path_str(), "", false, false, None, None).unwrap();
        assert!(empty.hits.is_empty());
        assert_eq!(empty.files_scanned, 0);

        let uni =
            search_workspace_files_impl(&ws.path_str(), "głośne", false, true, None, None).unwrap();
        assert_eq!(uni.hits.len(), 1);
        assert_eq!(uni.hits[0].col, 1);
        assert_eq!(uni.hits[0].match_len, 6);
    }
}
