use crate::paths::primary_noven_dir;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct OutboxMutation {
    pub client_mutation_id: String,
    #[serde(default)]
    pub base_updated_at: Option<String>,
    pub op: String,
    pub endpoint: String,
    pub method: String,
    pub payload: serde_json::Value,
    pub created_at: String,
}

fn sanitize_project_id(project_id: &str) -> String {
    let cleaned: String = project_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "default".to_string()
    } else {
        cleaned
    }
}

pub fn outbox_file_path(project_id: &str) -> PathBuf {
    primary_noven_dir()
        .join("ide_outbox")
        .join(format!("{}.jsonl", sanitize_project_id(project_id)))
}

pub fn append_mutation_to_path(
    path: &Path,
    mutation: &OutboxMutation,
) -> Result<(), std::io::Error> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let line = serde_json::to_string(mutation)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    writeln!(file, "{}", line)?;
    Ok(())
}

pub fn read_pending_mutations_from_path(path: &Path) -> Result<Vec<OutboxMutation>, std::io::Error> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let file = fs::File::open(path)?;
    let reader = BufReader::new(file);
    let mut out = Vec::new();
    for line in reader.lines() {
        let line = line?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(m) = serde_json::from_str::<OutboxMutation>(trimmed) {
            out.push(m);
        }
    }
    Ok(out)
}

pub fn remove_committed_mutations_from_path(
    path: &Path,
    committed_ids: &[String],
) -> Result<usize, std::io::Error> {
    if !path.exists() || committed_ids.is_empty() {
        return Ok(0);
    }
    let existing = read_pending_mutations_from_path(path)?;
    let total_before = existing.len();
    let remaining: Vec<OutboxMutation> = existing
        .into_iter()
        .filter(|m| !committed_ids.contains(&m.client_mutation_id))
        .collect();
    let removed = total_before.saturating_sub(remaining.len());

    if remaining.is_empty() {
        let _ = fs::remove_file(path);
    } else {
        let tmp_path = path.with_extension(format!("jsonl.tmp.{}", std::process::id()));
        {
            let mut f = fs::File::create(&tmp_path)?;
            for m in &remaining {
                let line = serde_json::to_string(m)
                    .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
                writeln!(f, "{}", line)?;
            }
        }
        fs::rename(&tmp_path, path)?;
    }

    Ok(removed)
}

pub fn append_mutation(
    project_id: &str,
    mutation: &OutboxMutation,
) -> Result<PathBuf, std::io::Error> {
    let path = outbox_file_path(project_id);
    append_mutation_to_path(&path, mutation)?;
    Ok(path)
}

pub fn read_pending_mutations(project_id: &str) -> Result<Vec<OutboxMutation>, std::io::Error> {
    read_pending_mutations_from_path(&outbox_file_path(project_id))
}

pub fn remove_committed_mutations(
    project_id: &str,
    committed_ids: &[String],
) -> Result<usize, std::io::Error> {
    remove_committed_mutations_from_path(&outbox_file_path(project_id), committed_ids)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_outbox_append_read_and_remove() {
        let temp_dir = std::env::temp_dir().join(format!(
            "noven_outbox_test_{}_{}",
            std::process::id(),
            uuid::Uuid::new_v4().simple()
        ));
        let path = temp_dir.join("proj1.jsonl");

        let m1 = OutboxMutation {
            client_mutation_id: "mut-1".to_string(),
            base_updated_at: None,
            op: "create_task".to_string(),
            endpoint: "/api/projects/p1/tasks".to_string(),
            method: "POST".to_string(),
            payload: serde_json::json!({ "title": "Offline task 1" }),
            created_at: "2026-12-13T10:00:00Z".to_string(),
        };
        let m2 = OutboxMutation {
            client_mutation_id: "mut-2".to_string(),
            base_updated_at: Some("2026-12-13T09:59:00Z".to_string()),
            op: "update_note".to_string(),
            endpoint: "/api/projects/p1/notes/n1".to_string(),
            method: "PUT".to_string(),
            payload: serde_json::json!({ "content": "Updated offline" }),
            created_at: "2026-12-13T10:01:00Z".to_string(),
        };

        append_mutation_to_path(&path, &m1).unwrap();
        append_mutation_to_path(&path, &m2).unwrap();

        let pending = read_pending_mutations_from_path(&path).unwrap();
        assert_eq!(pending.len(), 2);
        assert_eq!(pending[0].client_mutation_id, "mut-1");
        assert_eq!(pending[1].client_mutation_id, "mut-2");

        let removed = remove_committed_mutations_from_path(&path, &["mut-1".to_string()]).unwrap();
        assert_eq!(removed, 1);

        let remaining = read_pending_mutations_from_path(&path).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].client_mutation_id, "mut-2");

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
