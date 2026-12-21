use axum::{
    body::{to_bytes, Body},
    extract::{Request, State},
    http::{HeaderValue, Method, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json,
};
use crate::api_server::error::ApiError;
use crate::api_server::routes::{resolve_request_source, AppState};

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut res = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        res |= x ^ y;
    }
    res == 0
}

/// Middleware autoryzacji sprawdzające nagłówek `Authorization: Bearer <token>`
/// Chroni wszystkie endpointy domenowe Noven API przed dostępem bez uprawnień (ARCH-03, SEC-01)
pub async fn require_auth(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let headers = req.headers();
    if let Some(auth_header) = headers.get("authorization") {
        if let Ok(auth_str) = auth_header.to_str() {
            if let Some(token) = auth_str.strip_prefix("Bearer ") {
                if constant_time_eq(token.as_bytes(), state.token.as_bytes()) {
                    return Ok(next.run(req).await);
                }
            }
        }
    }
    Err(ApiError::Unauthorized)
}

/// Middleware idempotentności dla mutacji Outbox (`X-Idempotency-Key`).
/// Jeśli mutacja o tym kluczu została już przetworzona w `processed_mutations`, zwraca zapisany JSON.
pub async fn idempotency_guard(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let method = req.method().clone();
    if !matches!(method, Method::POST | Method::PUT | Method::PATCH | Method::DELETE) {
        return Ok(next.run(req).await);
    }

    let idempotency_key = req
        .headers()
        .get("x-idempotency-key")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let Some(mutation_id) = idempotency_key else {
        return Ok(next.run(req).await);
    };

    let source = resolve_request_source(req.headers(), Some("noven_ide")).to_string();

    if let Ok(Some(cached_json)) = state.db.read(|conn| {
        match conn.query_row(
            "SELECT result_json FROM processed_mutations WHERE client_mutation_id = ?1",
            [&mutation_id],
            |row| row.get::<_, String>(0),
        ) {
            Ok(v) => Ok(Some(v)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e),
        }
    }) {
        let parsed: serde_json::Value =
            serde_json::from_str(&cached_json).unwrap_or_else(|_| serde_json::json!({ "ok": true }));
        let mut resp = (StatusCode::OK, Json(parsed)).into_response();
        resp.headers_mut().insert("x-idempotent-replay", HeaderValue::from_static("true"));
        return Ok(resp);
    }

    let response = next.run(req).await;
    if !response.status().is_success() {
        return Ok(response);
    }

    let (parts, body) = response.into_parts();
    let bytes = to_bytes(body, 2 * 1024 * 1024)
        .await
        .map_err(|e| ApiError::Internal(format!("Błąd odczytu odpowiedzi idempotency: {}", e)))?;

    let result_json = String::from_utf8(bytes.to_vec())
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "{}".to_string());

    let _ = state.db.write(|tx| {
        tx.execute(
            "DELETE FROM processed_mutations WHERE processed_at < datetime('now', '-7 days')",
            [],
        )?;
        tx.execute(
            "INSERT OR IGNORE INTO processed_mutations (client_mutation_id, source, result_json, processed_at)
             VALUES (?1, ?2, ?3, datetime('now'))",
            rusqlite::params![mutation_id, source, result_json],
        )?;
        Ok(())
    });

    Ok(Response::from_parts(parts, Body::from(bytes)))
}
