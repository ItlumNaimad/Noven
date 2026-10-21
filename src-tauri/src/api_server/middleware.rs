use axum::{
    extract::{Request, State},
    middleware::Next,
    response::Response,
};
use crate::api_server::error::ApiError;
use crate::api_server::routes::AppState;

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
            if auth_str.starts_with("Bearer ") {
                let token = &auth_str[7..];
                if constant_time_eq(token.as_bytes(), state.token.as_bytes()) {
                    return Ok(next.run(req).await);
                }
            }
        }
    }
    Err(ApiError::Unauthorized)
}
