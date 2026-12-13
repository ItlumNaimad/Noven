use noven_marketplace_api::{create_router, AppState};
use std::net::SocketAddr;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() {
    let port: u16 = std::env::var("MARKETPLACE_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(48910);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let listener = TcpListener::bind(addr)
        .await
        .expect("Failed to bind marketplace-api TCP listener");
    println!("noven-marketplace-api listening on http://{addr}");
    axum::serve(listener, create_router(AppState::in_memory()))
        .await
        .expect("marketplace-api server error");
}
