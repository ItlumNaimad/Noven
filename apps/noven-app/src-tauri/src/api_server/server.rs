use crate::api_server::auth;
use crate::api_server::routes::{self, AppState};
use crate::db::connection::Database;
use std::net::SocketAddr;
use tokio::net::TcpListener;
use tower_http::cors::CorsLayer;

pub async fn start_api_server(
    db: Database,
    event_bus: crate::events::EventBus,
    active_context: crate::context::ActiveContextStore,
    app_handle: Option<tauri::AppHandle>,
) -> Result<u16, Box<dyn std::error::Error + Send + Sync>> {
    let token = auth::get_or_create_api_token();

    // Próbujemy port 48901 (zgodnie z AGENTS.md), jeśli zajęty wybieramy dynamiczny port 0
    let listener = match TcpListener::bind("127.0.0.1:48901").await {
        Ok(l) => l,
        Err(_) => TcpListener::bind("127.0.0.1:0").await?,
    };

    let local_addr = listener.local_addr()?;
    let port = local_addr.port();
    auth::save_api_port(port);
    auth::start_heartbeat_loop();

    log::info!("Noven API Server uruchomiony na porcie: {}", port);

    use axum::http::{header::{AUTHORIZATION, CONTENT_TYPE}, HeaderValue, Method};

    let allowed_origins = [
        HeaderValue::from_static("tauri://localhost"),
        HeaderValue::from_static("http://tauri.localhost"),
        HeaderValue::from_static("https://tauri.localhost"),
        HeaderValue::from_static("http://localhost:1420"),
        HeaderValue::from_static("http://127.0.0.1:1420"),
        HeaderValue::from_static("http://localhost:5173"),
        HeaderValue::from_static("http://127.0.0.1:5173"),
        HeaderValue::from_static("http://localhost:5174"),
        HeaderValue::from_static("http://127.0.0.1:5174"),
    ];

    let cors = CorsLayer::new()
        .allow_origin(allowed_origins)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::DELETE,
            Method::PATCH,
            Method::OPTIONS,
        ])
        .allow_headers([AUTHORIZATION, CONTENT_TYPE]);

    let state = AppState {
        db,
        token,
        app_handle,
        event_bus,
        active_context,
    };

    let app = routes::create_router(state).layer(cors);

    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await {
            log::error!("Błąd działania serwera API: {}", e);
        }
    });

    Ok(port)
}
