use crate::api_server::auth::get_noven_dirs;
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct LockEntry {
    pub resource: String,
    pub locked_by: String,
    pub created_at: String,
    pub until: String,
    pub ttl_seconds: u64,
}

fn resource_to_filename(resource: &str) -> String {
    let clean: String = resource
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let trimmed = clean.trim_matches('_');
    if trimmed.is_empty() {
        "root.lock.json".to_string()
    } else {
        format!("{}.lock.json", trimmed)
    }
}

fn ensure_locks_dir(dir: &PathBuf) -> PathBuf {
    let locks_dir = dir.join("locks");
    let _ = fs::create_dir_all(&locks_dir);
    locks_dir
}

pub fn list_active_locks() -> Vec<LockEntry> {
    let dirs = get_noven_dirs();
    let now = Utc::now();
    let mut locks = Vec::new();
    let mut seen_resources = std::collections::HashSet::new();

    for noven_dir in &dirs {
        let locks_dir = noven_dir.join("locks");
        if !locks_dir.exists() {
            continue;
        }

        if let Ok(entries) = fs::read_dir(&locks_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|s| s.to_str()) == Some("json") {
                    if let Ok(content) = fs::read_to_string(&path) {
                        if let Ok(lock) = serde_json::from_str::<LockEntry>(&content) {
                            // Sprawdzamy czy lock nie wygasł
                            let is_expired = match DateTime::parse_from_rfc3339(&lock.until) {
                                Ok(until_dt) => now > until_dt.with_timezone(&Utc),
                                Err(_) => true,
                            };

                            if is_expired {
                                // Usuwamy wygasły lock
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
    let dirs = get_noven_dirs();
    let now = Utc::now();

    for noven_dir in &dirs {
        let lock_path = noven_dir.join("locks").join(&fname);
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

    None
}

pub fn acquire_lock(
    resource: &str,
    locked_by: &str,
    ttl_seconds: Option<u64>,
    force: bool,
) -> Result<LockEntry, String> {
    let ttl = ttl_seconds.unwrap_or(7200); // Domyślnie 2h (zgodnie z AGENTS.md)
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
        ttl_seconds: ttl,
    };

    let fname = resource_to_filename(resource);
    let content = serde_json::to_string_pretty(&entry)
        .map_err(|e| format!("Błąd serializacji locka: {}", e))?;

    let dirs = get_noven_dirs();
    for noven_dir in &dirs {
        let locks_dir = ensure_locks_dir(noven_dir);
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
    let dirs = get_noven_dirs();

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
    for noven_dir in &dirs {
        let lock_path = noven_dir.join("locks").join(&fname);
        if lock_path.exists() {
            if fs::remove_file(&lock_path).is_ok() {
                removed = true;
            }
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
    fn test_acquire_and_release_lock_lifecycle() {
        let test_res = "test/resource/spec.md";
        let locked_by = "kimi";

        // 1. Zdobądź blokadę
        let lock = acquire_lock(test_res, locked_by, Some(3600), false)
            .expect("Powinno udać się zdobyć blokadę");
        assert_eq!(lock.resource, test_res);
        assert_eq!(lock.locked_by, locked_by);

        // 2. Próba zdobycia przez innego agenta powinna zwrócić błąd konfliktu
        let conflict = acquire_lock(test_res, "freebuff", Some(3600), false);
        assert!(conflict.is_err());
        assert!(conflict.unwrap_err().contains("jest obecnie zablokowany"));

        // 3. Wymuszenie (--force) powinno nadpisać blokadę
        let forced = acquire_lock(test_res, "freebuff", Some(3600), true)
            .expect("Force powinno nadpisać lock");
        assert_eq!(forced.locked_by, "freebuff");

        // 4. Zwolnij blokadę
        let released = release_lock(test_res, Some("freebuff"), false)
            .expect("Powinno udać się zwolnić blokadę");
        assert!(released);

        // 5. Po zwolnieniu powtórne sprawdzenie
        let after = get_lock(test_res);
        assert!(after.is_none());
    }
}
