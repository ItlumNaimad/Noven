use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, USER_AGENT, ACCEPT};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use crate::db::models::GitHubRepoInfo;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubApiLabel {
    pub id: Option<i64>,
    pub name: String,
    pub color: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubApiMilestone {
    pub id: i64,
    pub number: i64,
    pub title: String,
    pub due_on: Option<String>,
    pub description: Option<String>,
    pub state: Option<String>,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubApiIssue {
    pub id: i64,
    pub number: i64,
    pub node_id: String,
    pub title: String,
    pub body: Option<String>,
    pub state: String, // "open" | "closed"
    pub html_url: String,
    pub labels: Vec<GitHubApiLabel>,
    pub milestone: Option<GitHubApiMilestone>,
    pub pull_request: Option<serde_json::Value>,
    pub updated_at: String,
    pub created_at: String,
    pub closed_at: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RepoOwnerApi {
    login: String,
}

#[derive(Debug, Deserialize)]
struct RepoApiItem {
    id: i64,
    name: String,
    full_name: String,
    owner: RepoOwnerApi,
    private: bool,
    html_url: String,
    description: Option<String>,
    open_issues_count: i64,
}

pub struct GitHubClient {
    client: reqwest::Client,
    base_url: String,
}

impl GitHubClient {
    pub fn new(token: &str) -> Result<Self, String> {
        let mut headers = HeaderMap::new();
        headers.insert(
            USER_AGENT,
            HeaderValue::from_static("Noven-Desktop-App/1.0"),
        );
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {}", token))
                .map_err(|e| format!("Nieprawidłowy nagłówek autoryzacji: {}", e))?,
        );
        headers.insert(
            ACCEPT,
            HeaderValue::from_static("application/vnd.github+json"),
        );

        let client = reqwest::Client::builder()
            .default_headers(headers)
            .timeout(Duration::from_secs(12))
            .build()
            .map_err(|e| format!("Błąd budowania klienta HTTP: {}", e))?;

        Ok(Self {
            client,
            base_url: "https://api.github.com".to_string(),
        })
    }

    /// Pobiera listę repozytoriów użytkownika
    pub async fn list_user_repos(&self) -> Result<Vec<GitHubRepoInfo>, String> {
        let url = format!("{}/user/repos?per_page=100&sort=updated", self.base_url);
        let resp = self.client.get(&url).send().await
            .map_err(|e| format!("Błąd pobierania repozytoriów: {}", e))?;

        if !resp.status().is_success() {
            return Err(format!("GitHub API błąd repozytoriów: status {}", resp.status()));
        }

        let items = resp.json::<Vec<RepoApiItem>>().await
            .map_err(|e| format!("Błąd parsowania repozytoriów: {}", e))?;

        Ok(items.into_iter().map(|r| GitHubRepoInfo {
            id: r.id,
            name: r.name,
            full_name: r.full_name,
            owner: r.owner.login,
            is_private: r.private,
            html_url: r.html_url,
            description: r.description,
            open_issues_count: r.open_issues_count,
        }).collect())
    }

    /// Pobiera Issues z repozytorium (z paginacją do 300 najnowszych i z pominięciem Pull Requestów)
    pub async fn list_issues(&self, owner: &str, repo: &str) -> Result<Vec<GitHubApiIssue>, String> {
        let mut all_issues = Vec::new();
        for page in 1..=3 {
            let url = format!(
                "{}/repos/{}/{}/issues?state=all&per_page=100&page={}&sort=updated",
                self.base_url, owner, repo, page
            );
            let resp = self.client.get(&url).send().await
                .map_err(|e| format!("Błąd pobierania zadań z GitHuba: {}", e))?;

            if !resp.status().is_success() {
                return Err(format!("GitHub API błąd pobierania Issues: status {}", resp.status()));
            }

            let items = resp.json::<Vec<GitHubApiIssue>>().await
                .map_err(|e| format!("Błąd parsowania Issues: {}", e))?;

            let count = items.len();
            // Filtrujemy Pull Requesty (GitHub zwraca PRy w endpointzie issues)
            all_issues.extend(items.into_iter().filter(|i| i.pull_request.is_none()));
            if count < 100 {
                break;
            }
        }

        Ok(all_issues)
    }

    /// Tworzy nowe Issue na GitHubie
    pub async fn create_issue(
        &self,
        owner: &str,
        repo: &str,
        title: &str,
        body: &str,
        labels: &[String],
    ) -> Result<GitHubApiIssue, String> {
        let url = format!("{}/repos/{}/{}/issues", self.base_url, owner, repo);
        
        let payload = serde_json::json!({
            "title": title,
            "body": body,
            "labels": labels
        });

        let resp = self.client.post(&url)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Błąd tworzenia Issue na GitHubie: {}", e))?;

        if !resp.status().is_success() {
            let err_text = resp.text().await.unwrap_or_default();
            return Err(format!("GitHub API odrzuciło utworzenie Issue: {}", err_text));
        }

        resp.json::<GitHubApiIssue>().await
            .map_err(|e| format!("Błąd parsowania odpowiedzi po utworzeniu Issue: {}", e))
    }

    /// Aktualizuje istniejące Issue na GitHubie (tytuł, opis, stan open/closed, etykiety)
    #[allow(clippy::too_many_arguments)]
    pub async fn update_issue(
        &self,
        owner: &str,
        repo: &str,
        issue_number: i64,
        title: Option<&str>,
        body: Option<&str>,
        state: Option<&str>,
        labels: Option<&[String]>,
    ) -> Result<GitHubApiIssue, String> {
        let url = format!("{}/repos/{}/{}/issues/{}", self.base_url, owner, repo, issue_number);
        
        let mut map = serde_json::Map::new();
        if let Some(t) = title {
            map.insert("title".to_string(), serde_json::Value::String(t.to_string()));
        }
        if let Some(b) = body {
            map.insert("body".to_string(), serde_json::Value::String(b.to_string()));
        }
        if let Some(s) = state {
            map.insert("state".to_string(), serde_json::Value::String(s.to_string()));
        }
        if let Some(l) = labels {
            map.insert("labels".to_string(), serde_json::to_value(l).unwrap_or(serde_json::Value::Array(vec![])));
        }

        let resp = self.client.patch(&url)
            .json(&serde_json::Value::Object(map))
            .send()
            .await
            .map_err(|e| format!("Błąd aktualizacji Issue #{}: {}", issue_number, e))?;

        if !resp.status().is_success() {
            let err_text = resp.text().await.unwrap_or_default();
            return Err(format!("GitHub API błąd aktualizacji Issue #{}: {}", issue_number, err_text));
        }

        resp.json::<GitHubApiIssue>().await
            .map_err(|e| format!("Błąd parsowania zaktualizowanego Issue: {}", e))
    }


    /// Pobiera pojedyncze Issue z GitHuba
    pub async fn get_issue(&self, owner: &str, repo: &str, issue_number: i64) -> Result<GitHubApiIssue, String> {
        let url = format!("{}/repos/{}/{}/issues/{}", self.base_url, owner, repo, issue_number);
        let resp = self.client.get(&url).send().await
            .map_err(|e| format!("Błąd pobierania Issue #{}: {}", issue_number, e))?;
        if !resp.status().is_success() {
            return Err(format!("GitHub API błąd Issue #{}: status {}", issue_number, resp.status()));
        }
        resp.json::<GitHubApiIssue>().await
            .map_err(|e| format!("Błąd parsowania Issue #{}: {}", issue_number, e))
    }

    /// Pobiera kamienie milowe (Milestones) repozytorium do mapowania ze Sprintami
    pub async fn list_milestones(&self, owner: &str, repo: &str) -> Result<Vec<GitHubApiMilestone>, String> {
        let url = format!("{}/repos/{}/{}/milestones?state=all&per_page=50", self.base_url, owner, repo);
        let resp = self.client.get(&url).send().await
            .map_err(|e| format!("Błąd pobierania milestones: {}", e))?;
        if !resp.status().is_success() {
            return Err(format!("GitHub API błąd milestones: status {}", resp.status()));
        }
        resp.json::<Vec<GitHubApiMilestone>>().await
            .map_err(|e| format!("Błąd parsowania milestones: {}", e))
    }

    /// Upewnia się, że etykieta statusu (np. status:in-progress) istnieje w repozytorium
    pub async fn ensure_label_exists(
        &self,
        owner: &str,
        repo: &str,
        name: &str,
        color: &str,
        description: Option<&str>,
    ) -> Result<(), String> {
        let clean_color = color.trim_start_matches('#');
        let check_url = format!("{}/repos/{}/{}/labels/{}", self.base_url, owner, repo, urlencoding::encode(name));
        
        let check_resp = self.client.get(&check_url).send().await;
        if let Ok(resp) = check_resp {
            if resp.status().is_success() {
                return Ok(()); // Etykieta już istnieje
            }
        }

        // Utwórz etykietę jeśli jej nie ma
        let create_url = format!("{}/repos/{}/{}/labels", self.base_url, owner, repo);
        let payload = serde_json::json!({
            "name": name,
            "color": clean_color,
            "description": description.unwrap_or("Noven status label")
        });

        let _ = self.client.post(&create_url).json(&payload).send().await;
        Ok(())
    }
}

// Proste percent-encoding UTF-8 dla nazw etykiet w URL bez dodatkowych zależności
mod urlencoding {
    pub fn encode(s: &str) -> String {
        let mut out = String::with_capacity(s.len());
        for b in s.as_bytes() {
            if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
                out.push(*b as char);
            } else {
                out.push_str(&format!("%{:02X}", b));
            }
        }
        out
    }
}
