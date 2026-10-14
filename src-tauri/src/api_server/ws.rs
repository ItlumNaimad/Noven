use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Query, State,
    },
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::{Deserialize, Serialize};
use crate::api_server::routes::AppState;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct NovenEvent {
    #[serde(rename = "type")]
    pub event_type: String,
    pub payload: serde_json::Value,
    pub source: String,
    pub timestamp: String,
}

impl NovenEvent {
    pub fn new(event_type: &str, payload: serde_json::Value, source: &str) -> Self {
        Self {
            event_type: event_type.to_string(),
            payload,
            source: source.to_string(),
            timestamp: chrono::Utc::now().to_rfc3339(),
        }
    }
}

#[derive(Deserialize)]
pub struct WsAuthQuery {
    pub token: Option<String>,
}

pub async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
    Query(query): Query<WsAuthQuery>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let mut authorized = false;

    // 1. Sprawdź parametr URL ?token=...
    if let Some(t) = query.token {
        if t == state.token {
            authorized = true;
        }
    }

    // 2. Sprawdź nagłówek Authorization: Bearer ...
    if !authorized {
        if let Some(auth_header) = headers.get("authorization") {
            if let Ok(auth_str) = auth_header.to_str() {
                if auth_str.starts_with("Bearer ") && &auth_str[7..] == state.token {
                    authorized = true;
                }
            }
        }
    }

    if !authorized {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({
                "error": "Unauthorized",
                "message": "Brakujący lub nieprawidłowy token dla WebSocket. Podaj ?token=... w URL lub nagłówek Authorization: Bearer <token>"
            })),
        ));
    }

    Ok(ws.on_upgrade(move |socket| handle_socket(socket, state)))
}

async fn handle_socket(mut socket: WebSocket, state: AppState) {
    let mut rx = state.event_tx.subscribe();

    // Wyślij powitalne zdarzenie inicjalizacyjne
    let welcome = NovenEvent::new(
        "connection.established",
        serde_json::json!({
            "status": "connected",
            "app": "Noven",
            "version": "1.0.0"
        }),
        "api_server",
    );

    if let Ok(welcome_json) = serde_json::to_string(&welcome) {
        if socket.send(Message::Text(welcome_json)).await.is_err() {
            return;
        }
    }

    loop {
        tokio::select! {
            // Przesyłanie zdarzeń z szyny aplikacji do klienta WebSocket (CLI / AI subagent)
            recv_res = rx.recv() => {
                match recv_res {
                    Ok(event) => {
                        if let Ok(json_str) = serde_json::to_string(&event) {
                            if socket.send(Message::Text(json_str)).await.is_err() {
                                break;
                            }
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(lagged)) => {
                        log::warn!("WebSocket klient opuścił {} zdarzeń", lagged);
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => {
                        break;
                    }
                }
            }

            // Odbieranie pakietów od klienta CLI (np. ping, polecenia)
            client_msg = socket.recv() => {
                match client_msg {
                    Some(Ok(Message::Text(text))) => {
                        if text == "ping" {
                            let pong = serde_json::json!({
                                "type": "pong",
                                "timestamp": chrono::Utc::now().to_rfc3339()
                            });
                            let _ = socket.send(Message::Text(pong.to_string())).await;
                        }
                    }
                    Some(Ok(Message::Ping(data))) => {
                        let _ = socket.send(Message::Pong(data)).await;
                    }
                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => {
                        break;
                    }
                    _ => {}
                }
            }
        }
    }
}
