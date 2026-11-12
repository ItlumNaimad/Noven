use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LlmMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone)]
pub struct LlmReply {
    pub content: String,
    pub model_used: String,
}

#[derive(Serialize)]
struct ChatCompletionRequest<'a> {
    model: &'a str,
    messages: &'a [LlmMessage],
    temperature: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_tokens: Option<u32>,
}

#[derive(Deserialize)]
struct ChatCompletionResponse {
    choices: Vec<ChatChoice>,
}

#[derive(Deserialize)]
struct ChatChoice {
    message: ChatResponseMessage,
}

#[derive(Deserialize)]
struct ChatResponseMessage {
    content: Option<String>,
}

#[derive(Deserialize)]
struct ModelsResponse {
    data: Option<Vec<ModelItem>>,
}

#[derive(Deserialize)]
struct ModelItem {
    id: String,
}

pub fn build_chat_endpoints(api_url: &str) -> Vec<String> {
    let raw_url = api_url.trim().trim_end_matches('/');
    if raw_url.ends_with("/chat/completions") {
        vec![raw_url.to_string()]
    } else if raw_url.ends_with("/v1") || raw_url.ends_with("/openai") {
        vec![format!("{raw_url}/chat/completions")]
    } else {
        vec![
            format!("{raw_url}/v1/chat/completions"),
            format!("{raw_url}/chat/completions"),
        ]
    }
}

pub async fn list_available_models(api_url: &str, api_key: &str) -> Vec<String> {
    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
    {
        Ok(c) => c,
        Err(_) => return Vec::new(),
    };

    let base = api_url.trim().trim_end_matches('/');
    let endpoints = if base.ends_with("/v1") || base.ends_with("/openai") {
        vec![format!("{base}/models")]
    } else {
        vec![format!("{base}/v1/models"), format!("{base}/models")]
    };

    for ep in endpoints {
        let mut req = client.get(&ep);
        if !api_key.trim().is_empty() {
            req = req.header("Authorization", format!("Bearer {}", api_key.trim()));
        }
        if let Ok(res) = req.send().await {
            if res.status().is_success() {
                if let Ok(json) = res.json::<ModelsResponse>().await {
                    if let Some(items) = json.data {
                        let models: Vec<String> = items.into_iter().map(|m| m.id).collect();
                        if !models.is_empty() {
                            return models;
                        }
                    }
                }
            }
        }
    }
    Vec::new()
}

pub async fn query_llm_chat(
    api_url: &str,
    api_key: &str,
    model: &str,
    temperature: f32,
    max_tokens: Option<u32>,
    messages: &[LlmMessage],
    timeout_secs: u64,
) -> Result<LlmReply, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| e.to_string())?;

    let raw_url = api_url.trim().trim_end_matches('/');
    if raw_url.is_empty() {
        return Err("Adres URL API (Base URL) jest pusty. Uzupełnij go w Ustawieniach (np. http://127.0.0.1:1234 lub http://localhost:11434)".to_string());
    }

    let mut resolved_model = model.trim().to_string();
    if resolved_model.is_empty() {
        let available = list_available_models(raw_url, api_key).await;
        if let Some(first) = available.first() {
            resolved_model = first.clone();
        } else {
            return Err("Nie podano nazwy modelu i nie wykryto załadowanego modelu na serwerze AI (LM Studio / Ollama).".to_string());
        }
    }

    let candidate_endpoints = build_chat_endpoints(raw_url);
    let mut last_err = String::new();
    let clamped_temp = temperature.clamp(0.0, 1.5);

    for endpoint in candidate_endpoints {
        let payload = ChatCompletionRequest {
            model: &resolved_model,
            messages,
            temperature: clamped_temp,
            max_tokens,
        };

        let mut req = client.post(&endpoint).json(&payload);

        if !api_key.trim().is_empty() {
            req = req.header("Authorization", format!("Bearer {}", api_key.trim()));
        }

        let res = match req.send().await {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("Błąd połączenia z serwerem ({endpoint}): {e}");
                continue;
            }
        };

        let status = res.status();
        if status == reqwest::StatusCode::NOT_FOUND {
            last_err = format!("Endpoint {endpoint} zwrócił 404 Not Found");
            continue;
        }

        if !status.is_success() {
            let body = res.text().await.unwrap_or_default();
            let available = list_available_models(raw_url, api_key).await;
            if !available.is_empty() && !available.contains(&resolved_model) {
                return Err(format!(
                    "Model '{resolved_model}' nie jest dostępny. Dostępne modele na serwerze: [{}].",
                    available.join(", ")
                ));
            }
            return Err(format!("Serwer LLM zwrócił błąd {status}: {body}"));
        }

        let json: ChatCompletionResponse = res
            .json()
            .await
            .map_err(|e| format!("Błąd parsowania odpowiedzi modelu: {e}"))?;

        if let Some(first_choice) = json.choices.into_iter().next() {
            if let Some(content) = first_choice.message.content {
                let cleaned = content.trim().to_string();
                if !cleaned.is_empty() {
                    return Ok(LlmReply {
                        content: cleaned,
                        model_used: resolved_model,
                    });
                }
            }
        }

        return Err("Model zwrócił pustą treść odpowiedzi".to_string());
    }

    Err(last_err)
}

pub async fn query_llm(
    api_url: &str,
    api_key: &str,
    model: &str,
    temperature: f32,
    system_prompt: &str,
    user_prompt: &str,
) -> Result<String, String> {
    query_llm_with_timeout(api_url, api_key, model, temperature, system_prompt, user_prompt, 120).await
}

pub async fn query_llm_with_timeout(
    api_url: &str,
    api_key: &str,
    model: &str,
    temperature: f32,
    system_prompt: &str,
    user_prompt: &str,
    timeout_secs: u64,
) -> Result<String, String> {
    let msgs = vec![
        LlmMessage {
            role: "system".to_string(),
            content: system_prompt.to_string(),
        },
        LlmMessage {
            role: "user".to_string(),
            content: user_prompt.to_string(),
        },
    ];
    let reply = query_llm_chat(api_url, api_key, model, temperature, Some(1536), &msgs, timeout_secs).await?;
    Ok(reply.content)
}

pub async fn test_ai_connection(api_url: &str, api_key: &str, model: &str) -> Result<String, String> {
    let raw_url = api_url.trim().trim_end_matches('/');
    if raw_url.is_empty() {
        return Err("Adres URL API (Base URL) jest pusty. Wpisz np. http://127.0.0.1:1234 dla LM Studio lub http://localhost:11434 dla Ollama.".to_string());
    }

    let mut model_to_use = model.trim().to_string();
    if model_to_use.is_empty() {
        let available = list_available_models(raw_url, api_key).await;
        if let Some(first) = available.first() {
            model_to_use = first.clone();
        } else {
            return Err("Nie podano nazwy modelu i nie wykryto żadnego załadowanego modelu na serwerze. Upewnij się, że serwer AI (LM Studio / Ollama) działa i ma załadowany model.".to_string());
        }
    }

    let msgs = vec![
        LlmMessage {
            role: "system".to_string(),
            content: "Jesteś asystentem weryfikacji API w aplikacji Noven.".to_string(),
        },
        LlmMessage {
            role: "user".to_string(),
            content: "Odpowiedz jednym krótkim zdaniem po polsku: Połączenie działa poprawnie.".to_string(),
        },
    ];

    let reply = query_llm_chat(api_url, api_key, &model_to_use, 0.2, Some(128), &msgs, 10).await?;
    Ok(format!("Sukces! Model: {} — {}", reply.model_used, reply.content))
}

fn clean_list_item(line: &str) -> Option<String> {
    let mut s = line.trim();
    if s.is_empty() || s.starts_with('#') || s.starts_with("```") {
        return None;
    }
    for prefix in ["+[] ", "+[ ] ", "- [ ] ", "* [ ] ", "- ", "* ", "• "] {
        if let Some(rest) = s.strip_prefix(prefix) {
            s = rest.trim();
            break;
        }
    }
    if let Some(first) = s.chars().next() {
        if first.is_ascii_digit() {
            if let Some((_, rest)) = s.split_once(". ") {
                s = rest.trim();
            }
        }
    }
    // Usuń ewentualne podwójne/pojedyncze gwiazdki markdown z lokalnych modeli
    let stripped = s.replace("**", "");
    let cleaned = stripped
        .trim_start_matches("*{")
        .trim_end_matches('}')
        .trim()
        .to_string();
    if cleaned.len() >= 3 {
        Some(cleaned)
    } else {
        None
    }
}

pub async fn generate_subtasks(
    api_url: &str,
    api_key: &str,
    model: &str,
    title: &str,
    description: &str,
) -> Result<Vec<String>, String> {
    let system = "Jesteś analitykiem zadań w aplikacji Noven.\n\
ZADANIE: Rozbij poniższe zadanie na 3 do 5 krótkich, konkretnych, wykonalnych kroków.\n\
FORMAT ODPOWIEDZI:\n\
- Wyłącznie lista kroków, każdy od nowej linii zaczynającej się od '- '.\n\
- Bez numeracji, bez wstępów, bez podsumowań i bez znaków '**'.";
    let desc = if description.trim().is_empty() {
        "(brak dodatkowego opisu)".to_string()
    } else {
        description.trim().to_string()
    };
    let user = format!("Zadanie: {title}\nOpis: {desc}");

    let msgs = vec![
        LlmMessage {
            role: "system".to_string(),
            content: system.to_string(),
        },
        LlmMessage {
            role: "user".to_string(),
            content: user,
        },
    ];
    let reply = query_llm_chat(api_url, api_key, model, 0.35, Some(512), &msgs, 120).await?;

    let subtasks: Vec<String> = reply
        .content
        .lines()
        .filter_map(clean_list_item)
        .take(8)
        .collect();

    Ok(subtasks)
}

pub async fn extract_tasks_from_note(
    api_url: &str,
    api_key: &str,
    model: &str,
    note_content: &str,
) -> Result<Vec<String>, String> {
    let system = "Jesteś analitykiem notatek projektowych w aplikacji Noven.\n\
ZADANIE: Wyodrębnij z tekstu notatki 3 do 10 konkretnych zadań do wykonania (pomijaj już ukończone +[x]).\n\
FORMAT ODPOWIEDZI:\n\
- Zwróć WYŁĄCZNIE zwięzłe nazwy zadań, każda w nowej linii zaczynającej się od '- '.\n\
- Bez tagów @task{}, bez checkboxów +[], bez wstępów i wyjaśnień.";
    let clipped: String = note_content.chars().take(6000).collect();
    let user = format!("Treść notatki:\n{clipped}");

    let msgs = vec![
        LlmMessage {
            role: "system".to_string(),
            content: system.to_string(),
        },
        LlmMessage {
            role: "user".to_string(),
            content: user,
        },
    ];
    let reply = query_llm_chat(api_url, api_key, model, 0.25, Some(600), &msgs, 120).await?;

    let tasks: Vec<String> = reply
        .content
        .lines()
        .filter(|l| !l.trim().starts_with("+[x]"))
        .filter_map(clean_list_item)
        .filter(|t| t.len() <= 140)
        .take(15)
        .collect();

    Ok(tasks)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_chat_endpoints_variants() {
        assert_eq!(
            build_chat_endpoints("http://127.0.0.1:1234"),
            vec![
                "http://127.0.0.1:1234/v1/chat/completions",
                "http://127.0.0.1:1234/chat/completions"
            ]
        );
        assert_eq!(
            build_chat_endpoints("http://localhost:11434/v1/"),
            vec!["http://localhost:11434/v1/chat/completions"]
        );
        assert_eq!(
            build_chat_endpoints("https://generativelanguage.googleapis.com/v1beta/openai"),
            vec!["https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"]
        );
    }

    #[test]
    fn test_clean_list_item_avoids_double_checkbox_and_markdown_noise() {
        assert_eq!(clean_list_item("+[] Zrobić testy"), Some("Zrobić testy".to_string()));
        assert_eq!(clean_list_item("- **Poprawić parser**"), Some("Poprawić parser".to_string()));
        assert_eq!(clean_list_item("1. Dodać dokumentację"), Some("Dodać dokumentację".to_string()));
        assert_eq!(clean_list_item("# Nagłówek"), None);
    }
}
