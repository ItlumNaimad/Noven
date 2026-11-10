use serde::{Deserialize, Serialize};

#[derive(Serialize)]
struct ChatCompletionRequest<'a> {
    model: &'a str,
    messages: Vec<ChatMessage<'a>>,
    temperature: f32,
}

#[derive(Serialize)]
struct ChatMessage<'a> {
    role: &'a str,
    content: &'a str,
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
        vec![
            format!("{base}/v1/models"),
            format!("{base}/models"),
        ]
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

pub async fn query_llm(
    api_url: &str,
    api_key: &str,
    model: &str,
    temperature: f32,
    system_prompt: &str,
    user_prompt: &str,
) -> Result<String, String> {
    query_llm_with_timeout(api_url, api_key, model, temperature, system_prompt, user_prompt, 60).await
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
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| e.to_string())?;

    let raw_url = api_url.trim().trim_end_matches('/');
    if raw_url.is_empty() {
        return Err("Adres URL API (Base URL) jest pusty. Uzupełnij go w Ustawieniach (np. http://127.0.0.1:1234)".to_string());
    }

    // Jeśli model jest pusty, spróbuj automatycznie wykryć załadowany model z serwera
    let mut resolved_model = model.trim().to_string();
    if resolved_model.is_empty() {
        let available = list_available_models(raw_url, api_key).await;
        if let Some(first) = available.first() {
            resolved_model = first.clone();
        } else {
            return Err("Nie podano nazwy modelu i nie udało się automatycznie wykryć załadowanego modelu. Upewnij się, że w LM Studio załadowano model do pamięci.".to_string());
        }
    }

    // Przygotuj listę sprawdzanych ścieżek URL (obsługa http://127.0.0.1:1234 oraz /v1)
    let candidate_endpoints: Vec<String> = if raw_url.ends_with("/chat/completions") {
        vec![raw_url.to_string()]
    } else if raw_url.ends_with("/v1") || raw_url.ends_with("/openai") {
        vec![format!("{raw_url}/chat/completions")]
    } else {
        vec![
            format!("{raw_url}/v1/chat/completions"),
            format!("{raw_url}/chat/completions"),
        ]
    };

    let mut last_err = String::new();

    for endpoint in candidate_endpoints {
        let payload = ChatCompletionRequest {
            model: &resolved_model,
            messages: vec![
                ChatMessage {
                    role: "system",
                    content: system_prompt,
                },
                ChatMessage {
                    role: "user",
                    content: user_prompt,
                },
            ],
            temperature,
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
                    "Model '{resolved_model}' nie jest załadowany w LM Studio. Załadowane modele: [{}]. Wpisz jeden z nich w Ustawieniach.",
                    available.join(", ")
                ));
            }
            return Err(format!("Serwer LLM zwrócił kod błędu {status}: {body}"));
        }

        let json: ChatCompletionResponse = res
            .json()
            .await
            .map_err(|e| format!("Błąd parsowania odpowiedzi modelu: {e}"))?;

        if let Some(first_choice) = json.choices.into_iter().next() {
            if let Some(content) = first_choice.message.content {
                return Ok(content.trim().to_string());
            }
        }

        return Err("Model zwrócił pustą treść odpowiedzi".to_string());
    }

    Err(last_err)
}

pub async fn test_ai_connection(api_url: &str, api_key: &str, model: &str) -> Result<String, String> {
    let raw_url = api_url.trim().trim_end_matches('/');
    if raw_url.is_empty() {
        return Err("Adres URL API (Base URL) jest pusty. Wpisz np. http://127.0.0.1:1234 dla LM Studio".to_string());
    }

    let mut model_to_use = model.trim().to_string();
    if model_to_use.is_empty() {
        let available = list_available_models(raw_url, api_key).await;
        if let Some(first) = available.first() {
            model_to_use = first.clone();
        } else {
            return Err("Nie podano nazwy modelu i nie wykryto żadnego załadowanego modelu w LM Studio. Upewnij się, że w LM Studio kliknięto 'Start Server' oraz załadowano model do pamięci RAM/VRAM.".to_string());
        }
    }

    let system = "Jesteś asystentem weryfikacji API w aplikacji Noven.";
    let user = "Odpowiedz jednym krótkim zdaniem: Połączenie działa poprawnie.";
    let response = query_llm_with_timeout(api_url, api_key, &model_to_use, 0.2, system, user, 6).await?;
    Ok(format!("Sukces! Model: {} — {}", model_to_use, response))
}

pub async fn generate_subtasks(
    api_url: &str,
    api_key: &str,
    model: &str,
    title: &str,
    description: &str,
) -> Result<Vec<String>, String> {
    let system = "Jesteś analitykiem i architektem zadań w aplikacji Noven. Twoim zadaniem jest podzielenie zadania na 3-5 konkretnych, wykonalnych kroków/podzadań. Każdy krok ma być w nowej linii, rozpoczynający się od '- ' (myślnik i spacja). Zwróć wyłącznie listę podzadań, bez zbędnych wstępów.";
    let user = format!("Tytuł zadania: {title}\nOpis: {description}");

    let result = query_llm(api_url, api_key, model, 0.4, system, &user).await?;

    let subtasks = result
        .lines()
        .map(|line| line.trim())
        .filter(|line| !line.is_empty())
        .map(|line| {
            if line.starts_with('-') || line.starts_with('*') {
                line[1..].trim().to_string()
            } else {
                line.to_string()
            }
        })
        .collect();

    Ok(subtasks)
}

pub async fn extract_tasks_from_note(
    api_url: &str,
    api_key: &str,
    model: &str,
    note_content: &str,
) -> Result<Vec<String>, String> {
    let system = "Jesteś asystentem analizującym notatki projektowe w formacie NovumText. Twoim zadaniem jest wyodrębnienie z tekstu elementów, które powinny być zadaniami do zrobienia. Zwróć wyłącznie listę w formacie: '+[] Nazwa zadania'.";
    let user = format!("Treść notatki:\n{note_content}");

    let result = query_llm(api_url, api_key, model, 0.3, system, &user).await?;

    let tasks = result
        .lines()
        .map(|line| line.trim())
        .filter(|line| !line.is_empty() && line.starts_with("+["))
        .map(|line| line.to_string())
        .collect();

    Ok(tasks)
}
