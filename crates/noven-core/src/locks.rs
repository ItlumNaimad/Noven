use crate::paths::get_locks_dirs;
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct LockEntry {
    #[serde(alias = "path")]
    pub resource: String,
    #[serde(default)]
    pub locked_by: String,
    #[serde(default, alias = "locked_at")]
    pub created_at: String,
    #[serde(alias = "expires_at")]
    pub until: String,
    #[serde(default)]
    pub ttl_seconds: Option<u64>,
    #[serde(default)]
    pub files: Vec<String>,
    #[serde(default)]
    pub purpose: Option<String>,
}

pub fn resource_to_filename(resource: &str) -> String {
    let clean: String = resource
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = clean.trim_matches('_');
    if trimmed.is_empty() {
        "root.lock.json".to_string()
    } else {
        format!("{}.lock.json", trimmed)
    }
}

fn is_lock_file(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|s| s.to_str()),
        Some("json") | Some("lock")
    )
}

fn normalize_resource_path(input: &str) -> String {
    input
        .trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_end_matches('/')
        .to_string()
}

fn resource_matches(lock: &LockEntry, target: &str) -> bool {
    let norm_target = normalize_resource_path(target);
    let norm_lock = normalize_resource_path(&lock.resource);

    if !norm_lock.is_empty() {
        if norm_target == norm_lock {
            return true;
        }
        if norm_target.starts_with(&format!("{norm_lock}/"))
            || norm_lock.starts_with(&format!("{norm_target}/"))
        {
            return true;
        }
    }

    lock.files.iter().any(|f| {
        let nf = normalize_resource_path(f);
        !nf.is_empty()
            && (nf == norm_target
                || norm_target.starts_with(&format!("{nf}/"))
                || nf.starts_with(&format!("{norm_target}/")))
    })
}

pub fn list_active_locks() -> Vec<LockEntry> {
    let lock_dirs = get_locks_dirs();
    let now = Utc::now();
    let mut locks = Vec::new();
    let mut seen_resources = std::collections::HashSet::new();

    for locks_dir in &lock_dirs {
        if !locks_dir.exists() {
            continue;
        }

        if let Ok(entries) = fs::read_dir(locks_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if is_lock_file(&path) {
                    if let Ok(content) = fs::read_to_string(&path) {
                        if let Ok(lock) = serde_json::from_str::<LockEntry>(&content) {
                            let is_expired = match DateTime::parse_from_rfc3339(&lock.until) {
                                Ok(until_dt) => now > until_dt.with_timezone(&Utc),
                                Err(_) => true,
                            };

                            if is_expired {
                                let _ = fs::remove_file(&path);
                            } else if !seen_resources.contains(&lock.resource) {
                                seen_resources.insert(lock.resource.clone());
                                locks.push(lock);
                            }
                        }
                    }
                }
            }
        }
    }

    locks
}

pub fn get_lock(resource: &str) -> Option<LockEntry> {
    let fname = resource_to_filename(resource);
    let lock_dirs = get_locks_dirs();
    let now = Utc::now();

    for locks_dir in &lock_dirs {
        let lock_path = locks_dir.join(&fname);
        if lock_path.exists() {
            if let Ok(content) = fs::read_to_string(&lock_path) {
                if let Ok(lock) = serde_json::from_str::<LockEntry>(&content) {
                    let is_expired = match DateTime::parse_from_rfc3339(&lock.until) {
                        Ok(until_dt) => now > until_dt.with_timezone(&Utc),
                        Err(_) => true,
                    };

                    if is_expired {
                        let _ = fs::remove_file(&lock_path);
                    } else if lock.resource == resource {
                        return Some(lock);
                    }
                }
            }
        }
    }

    list_active_locks()
        .into_iter()
        .find(|l| l.resource == resource)
}

pub fn is_resource_locked(resource: &str, actor: Option<&str>) -> Option<LockEntry> {
    list_active_locks().into_iter().find(|lock| {
        let same_actor = actor.is_some_and(|a| !a.is_empty() && a == lock.locked_by);
        !same_actor && resource_matches(lock, resource)
    })
}

pub fn acquire_lock(
    resource: &str,
    locked_by: &str,
    ttl_seconds: Option<u64>,
    force: bool,
) -> Result<LockEntry, String> {
    let ttl = ttl_seconds.unwrap_or(7200);
    let now = Utc::now();
    let until = now + Duration::seconds(ttl as i64);

    if let Some(existing) = get_lock(resource) {
        if !force && existing.locked_by != locked_by {
            return Err(format!(
                "Zasób '{}' jest obecnie zablokowany przez '{}' do {}",
                resource, existing.locked_by, existing.until
            ));
        }
    }

    let entry = LockEntry {
        resource: resource.to_string(),
        locked_by: locked_by.to_string(),
        created_at: now.to_rfc3339(),
        until: until.to_rfc3339(),
        ttl_seconds: Some(ttl),
        files: Vec::new(),
        purpose: None,
    };

    let fname = resource_to_filename(resource);
    let content = serde_json::to_string_pretty(&entry)
        .map_err(|e| format!("Błąd serializacji locka: {}", e))?;

    let lock_dirs = get_locks_dirs();
    for locks_dir in &lock_dirs {
        let _ = fs::create_dir_all(locks_dir);
        let path = locks_dir.join(&fname);
        let _ = fs::write(&path, &content);
    }

    Ok(entry)
}

pub fn release_lock(
    resource: &str,
    locked_by: Option<&str>,
    force: bool,
) -> Result<bool, String> {
    let fname = resource_to_filename(resource);
    let lock_dirs = get_locks_dirs();

    if let Some(existing) = get_lock(resource) {
        if !force {
            if let Some(author) = locked_by {
                if author != existing.locked_by {
                    return Err(format!(
                        "Nie można zwolnić blokady: zasób jest zablokowany przez '{}', a żądanie wysłał '{}'",
                        existing.locked_by, author
                    ));
                }
            }
        }
    }

    let mut removed = false;
    for locks_dir in &lock_dirs {
        let lock_path = locks_dir.join(&fname);
        if lock_path.exists() && fs::remove_file(&lock_path).is_ok() {
            removed = true;
        }
    }

    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_resource_to_filename() {
        assert_eq!(
            resource_to_filename("src-tauri/src/nvt_parser/"),
            "src-tauri_src_nvt_parser.lock.json"
        );
        assert_eq!(
            resource_to_filename("noven-api-tests.json"),
            "noven-api-tests.json.lock.json"
        );
        assert_eq!(resource_to_filename(""), "root.lock.json");
    }

    #[test]
    fn test_lock_entry_supports_both_schemas() {
        let agent_schema = r#"{
            "path": "crates/noven-core/",
            "locked_by": "antigravity",
            "locked_at": "2026-12-13T10:00:00Z",
            "expires_at": "2099-12-13T12:00:00Z",
            "purpose": "Refactor core",
            "files": ["crates/noven-core/src/locks.rs"]
        }"#;
        let parsed: LockEntry = serde_json::from_str(agent_schema).unwrap();
        assert_eq!(parsed.resource, "crates/noven-core/");
        assert_eq!(parsed.locked_by, "antigravity");
        assert_eq!(parsed.until, "2099-12-13T12:00:00Z");
        assert_eq!(parsed.files, vec!["crates/noven-core/src/locks.rs"]);
        assert!(resource_matches(&parsed, "crates/noven-core/src/paths.rs"));
    }
}
