use std::process::Command;
use std::path::Path;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitStatusInfo {
    pub is_repo: bool,
    pub branch: String,
    pub is_clean: bool,
    pub modified_files: Vec<String>,
    pub untracked_files: Vec<String>,
    pub ahead_count: usize,
    pub behind_count: usize,
    pub remote_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitCommitInfo {
    pub hash: String,
    pub short_hash: String,
    pub message: String,
    pub author: String,
    pub date: String,
}

/// Sprawdza czy polecenie `git` jest dostępne w systemie.
pub fn is_git_available() -> bool {
    Command::new("git")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

/// Sprawdza czy dany katalog jest repozytorium git.
pub fn is_git_repo(path: &Path) -> bool {
    if !path.exists() {
        return false;
    }
    Command::new("git")
        .arg("rev-parse")
        .arg("--is-inside-work-tree")
        .current_dir(path)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

/// Inicjalizuje repozytorium git w wybranym folderze.
pub fn git_init(path: &Path) -> Result<String, String> {
    let output = Command::new("git")
        .arg("init")
        .current_dir(path)
        .output()
        .map_err(|e| format!("Błąd uruchamiania git init: {}", e))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

/// Pobiera szczegółowy status repozytorium Git.
pub fn git_status(path: &Path) -> Result<GitStatusInfo, String> {
    if !is_git_repo(path) {
        return Ok(GitStatusInfo {
            is_repo: false,
            branch: String::new(),
            is_clean: true,
            modified_files: Vec::new(),
            untracked_files: Vec::new(),
            ahead_count: 0,
            behind_count: 0,
            remote_url: None,
        });
    }

    // 1. Pobierz branch
    let branch_output = Command::new("git")
        .args(["branch", "--show-current"])
        .current_dir(path)
        .output()
        .map_err(|e| e.to_string())?;
    let mut branch = String::from_utf8_lossy(&branch_output.stdout).trim().to_string();
    if branch.is_empty() {
        branch = "HEAD (detached)".to_string();
    }

    // 2. Status porcelain
    let status_output = Command::new("git")
        .args(["status", "--porcelain"])
        .current_dir(path)
        .output()
        .map_err(|e| e.to_string())?;

    let status_str = String::from_utf8_lossy(&status_output.stdout);
    let mut modified = Vec::new();
    let mut untracked = Vec::new();

    for line in status_str.lines() {
        if line.len() >= 3 {
            let code = &line[0..2];
            let filename = line[3..].trim().to_string();
            if code == "??" {
                untracked.push(filename);
            } else {
                modified.push(filename);
            }
        }
    }

    // 3. Remote url
    let remote_output = Command::new("git")
        .args(["remote", "get-url", "origin"])
        .current_dir(path)
        .output()
        .ok();
    let remote_url = remote_output.and_then(|o| {
        if o.status.success() {
            Some(String::from_utf8_lossy(&o.stdout).trim().to_string())
        } else {
            None
        }
    });

    let is_clean = modified.is_empty() && untracked.is_empty();

    Ok(GitStatusInfo {
        is_repo: true,
        branch,
        is_clean,
        modified_files: modified,
        untracked_files: untracked,
        ahead_count: 0,
        behind_count: 0,
        remote_url,
    })
}

/// Wykonuje `git add .` i `git commit -m "<message>"`.
pub fn git_commit(path: &Path, message: &str) -> Result<String, String> {
    if !is_git_repo(path) {
        return Err("Wskazany katalog nie jest repozytorium Git".to_string());
    }

    // git add .
    let add_output = Command::new("git")
        .args(["add", "."])
        .current_dir(path)
        .output()
        .map_err(|e| format!("Błąd git add: {}", e))?;

    if !add_output.status.success() {
        return Err(String::from_utf8_lossy(&add_output.stderr).trim().to_string());
    }

    // git commit
    let commit_output = Command::new("git")
        .args(["commit", "-m", message])
        .current_dir(path)
        .output()
        .map_err(|e| format!("Błąd git commit: {}", e))?;

    if commit_output.status.success() {
        Ok(String::from_utf8_lossy(&commit_output.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&commit_output.stderr).trim().to_string())
    }
}

/// Pobiera listę ostatnich commitów.
pub fn git_log(path: &Path, limit: usize) -> Result<Vec<GitCommitInfo>, String> {
    if !is_git_repo(path) {
        return Ok(Vec::new());
    }

    let format_str = "%H|%h|%s|%an|%cI";
    let limit_str = format!("-n{}", limit);

    let output = Command::new("git")
        .args(["log", &limit_str, &format!("--format={}", format_str)])
        .current_dir(path)
        .output()
        .map_err(|e| e.to_string())?;

    if !output.status.success() {
        return Ok(Vec::new());
    }

    let out_str = String::from_utf8_lossy(&output.stdout);
    let mut commits = Vec::new();

    for line in out_str.lines() {
        let parts: Vec<&str> = line.split('|').collect();
        if parts.len() >= 5 {
            commits.push(GitCommitInfo {
                hash: parts[0].to_string(),
                short_hash: parts[1].to_string(),
                message: parts[2].to_string(),
                author: parts[3].to_string(),
                date: parts[4].to_string(),
            });
        }
    }

    Ok(commits)
}

/// Wykonuje `git push`.
pub fn git_push(path: &Path) -> Result<String, String> {
    let output = Command::new("git")
        .arg("push")
        .current_dir(path)
        .output()
        .map_err(|e| format!("Błąd uruchamiania git push: {}", e))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

/// Wykonuje `git pull`.
pub fn git_pull(path: &Path) -> Result<String, String> {
    let output = Command::new("git")
        .arg("pull")
        .current_dir(path)
        .output()
        .map_err(|e| format!("Błąd uruchamiania git pull: {}", e))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

/// Otwiera repozytorium bezpośrednio w aplikacji GitHub Desktop lub w domyślnej przeglądarce.
pub fn open_in_github_desktop(path: &Path) -> Result<(), String> {
    let path_str = path.to_str().ok_or("Nieprawidłowa ścieżka katalogu")?;

    #[cfg(target_os = "windows")]
    {
        // GitHub Desktop rejestruje CLI 'github' lub protokół URL 'x-github-client://openRepo/...'
        // Najpierw sprawdzamy polecenie 'github <path>'
        let res = Command::new("cmd")
            .args(["/C", "github", path_str])
            .spawn();

        if res.is_err() {
            // Alternatywa: protokół x-github-client://openRepo/{encoded_path}
            let uri = format!("x-github-client://openRepo/{}", urlencoding_simple(path_str));
            Command::new("cmd")
                .args(["/C", "start", "", &uri])
                .spawn()
                .map_err(|e| format!("Nie udało się otworzyć w GitHub Desktop: {}", e))?;
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let uri = format!("x-github-client://openRepo/{}", urlencoding_simple(path_str));
        Command::new("open")
            .arg(&uri)
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    Ok(())
}

fn urlencoding_simple(input: &str) -> String {
    input.replace('\\', "/").replace(' ', "%20")
}
