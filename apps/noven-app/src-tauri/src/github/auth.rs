use serde::Deserialize;
use std::process::Command;
use crate::settings::AppSettings;
use crate::db::models::GitHubAuthStatus;

#[derive(Debug, Deserialize)]
struct GitHubUserApi {
    login: String,
    avatar_url: Option<String>,
}

/// Rozpoznaje token GitHub z konfiguracji lub oficjalnego CLI `gh`
pub fn resolve_token(settings: &AppSettings) -> Result<(String, String), String> {
    // 1. Sprawdź PAT w ustawieniach
    if let Some(pat) = &settings.integrations.github_pat {
        let trimmed = pat.trim();
        if !trimmed.is_empty() {
            return Ok((trimmed.to_string(), "pat".to_string()));
        }
    }

    // 2. Sprawdź GitHub CLI (`gh auth token`), jeśli nie zostało wyłączone
    if !settings.integrations.github_disable_cli {
        if let Ok(output) = Command::new("gh").args(["auth", "token"]).output() {
            if output.status.success() {
                let token = String::from_utf8_lossy(&output.stdout).trim().to_string();
                if !token.is_empty() && !token.contains("Failed") {
                    return Ok((token, "cli".to_string()));
                }
            }
        }
    }

    let err_msg = if settings.integrations.github_disable_cli {
        "Automatyczne logowanie przez GitHub CLI (gh) jest wyłączone. Wprowadź Personal Access Token (PAT) albo włącz wykrywanie 'gh'."
    } else {
        "Brak aktywnego tokena GitHub. Wprowadź Personal Access Token (PAT) w ustawieniach lub zaloguj się przez 'gh auth login'."
    };
    Err(err_msg.to_string())
}

/// Sprawdza status uwierzytelnienia z API GitHuba
pub async fn check_auth_status(settings: &AppSettings) -> GitHubAuthStatus {
    let (token, method) = match resolve_token(settings) {
        Ok(res) => res,
        Err(err) => {
            return GitHubAuthStatus {
                is_authenticated: false,
                username: None,
                avatar_url: None,
                auth_method: None,
                error: Some(err),
            };
        }
    };

    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build() 
    {
        Ok(c) => c,
        Err(e) => {
            return GitHubAuthStatus {
                is_authenticated: false,
                username: None,
                avatar_url: None,
                auth_method: Some(method),
                error: Some(format!("Błąd klienta HTTP: {}", e)),
            };
        }
    };

    let response = client
        .get("https://api.github.com/user")
        .header("User-Agent", "Noven-Desktop-App/1.0")
        .header("Authorization", format!("Bearer {}", token))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await;

    match response {
        Ok(resp) => {
            if resp.status().is_success() {
                if let Ok(user) = resp.json::<GitHubUserApi>().await {
                    GitHubAuthStatus {
                        is_authenticated: true,
                        username: Some(user.login),
                        avatar_url: user.avatar_url,
                        auth_method: Some(method),
                        error: None,
                    }
                } else {
                    GitHubAuthStatus {
                        is_authenticated: false,
                        username: None,
                        avatar_url: None,
                        auth_method: Some(method),
                        error: Some("Błąd parsowania profilu użytkownika GitHub".to_string()),
                    }
                }
            } else if resp.status().as_u16() == 401 {
                GitHubAuthStatus {
                    is_authenticated: false,
                    username: None,
                    avatar_url: None,
                    auth_method: Some(method),
                    error: Some("Token GitHub wygasł lub jest nieprawidłowy (401 Unauthorized)".to_string()),
                }
            } else {
                GitHubAuthStatus {
                    is_authenticated: false,
                    username: None,
                    avatar_url: None,
                    auth_method: Some(method),
                    error: Some(format!("Błąd API GitHub (kod: {})", resp.status())),
                }
            }
        }
        Err(e) => GitHubAuthStatus {
            is_authenticated: false,
            username: None,
            avatar_url: None,
            auth_method: Some(method),
            error: Some(format!("Brak połączenia z api.github.com: {}", e)),
        },
    }
}
