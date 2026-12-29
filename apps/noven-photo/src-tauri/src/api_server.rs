use crate::ai_generator::{
    self, AiGenerateRequest, AiProviderHealth, AiProviderKind,
};
use crate::bg_removal;
use crate::bridge;
use crate::image_ops;
use axum::body::Bytes;
use axum::extract::{Request, State};
use axum::http::{header, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::{ImageFormat, ImageReader};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};
use tokio::net::TcpListener;
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

pub const DEFAULT_PHOTO_API_PORT: u16 = 48903;
pub const PORT_FILE_NAME: &str = ".photo_api_port";
pub const TOKEN_FILE_NAME: &str = ".photo_api_token";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PhotoActiveDocSummary {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub path: Option<String>,
    pub width: u32,
    pub height: u32,
    #[serde(alias = "layer_count")]
    pub layer_count: usize,
    #[serde(default, alias = "active_layer_id")]
    pub active_layer_id: Option<String>,
    pub dirty: bool,
}

pub type SharedActiveDoc = Arc<Mutex<Option<PhotoActiveDocSummary>>>;

#[derive(Clone)]
pub struct PhotoApiState {
    pub token: String,
    pub port: u16,
    pub active_doc: SharedActiveDoc,
    pub app_handle: Option<AppHandle>,
}

#[derive(Debug, Deserialize)]
struct OpenRequest {
    path: String,
}

#[derive(Debug, Deserialize)]
struct NewCanvasRequest {
    #[serde(default)]
    name: Option<String>,
    width: u32,
    height: u32,
    #[serde(default)]
    bg: Option<String>,
    #[serde(default, alias = "projectId")]
    project_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct InsertLayerRequest {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    path: Option<String>,
    #[serde(default, alias = "pngBase64")]
    png_base64: Option<String>,
    #[serde(default, alias = "dataUrl")]
    data_url: Option<String>,
    #[serde(default)]
    x: i32,
    #[serde(default)]
    y: i32,
}

#[derive(Debug, Default, Deserialize)]
struct AiHealthRequest {
    #[serde(default)]
    provider: Option<AiProviderKind>,
    #[serde(default, alias = "endpointUrl")]
    endpoint_url: Option<String>,
    #[serde(default, alias = "cliBinaryPath")]
    cli_binary_path: Option<String>,
}

#[derive(Debug, Deserialize)]
struct AiGenerateApiRequest {
    #[serde(flatten)]
    generator: AiGenerateRequest,
    #[serde(default, alias = "outputPath")]
    output_path: Option<String>,
    #[serde(default, alias = "insertAsLayer")]
    insert_as_layer: Option<bool>,
    #[serde(default, alias = "layerName")]
    layer_name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ExportApiRequest {
    #[serde(alias = "inputPath")]
    input_path: String,
    #[serde(alias = "outputPath")]
    output_path: String,
    #[serde(default)]
    width: Option<u32>,
    #[serde(default)]
    height: Option<u32>,
    #[serde(default)]
    format: Option<String>,
    #[serde(default)]
    quality: Option<u8>,
    #[serde(default)]
    resampling: Option<String>,
}

fn json_error(status: StatusCode, message: impl Into<String>) -> Response {
    (status, Json(json!({ "error": message.into() }))).into_response()
}

fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app
        .get_webview_window("main")
        .or_else(|| app.webview_windows().into_values().next())
    {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn read_existing_token(dirs: &[PathBuf]) -> Option<String> {
    for dir in dirs {
        let token_path = dir.join(TOKEN_FILE_NAME);
        if let Ok(raw) = fs::read_to_string(token_path) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

pub fn load_or_create_token_in_dirs(dirs: &[PathBuf]) -> String {
    if let Some(existing) = read_existing_token(dirs) {
        return existing;
    }
    format!("noven_photo_{}", Uuid::new_v4().simple())
}

pub fn persist_api_metadata_in_dirs(dirs: &[PathBuf], port: u16, token: &str) -> Result<(), String> {
    let mut last_err = None;
    let mut wrote_any = false;

    for dir in dirs {
        if let Err(e) = fs::create_dir_all(dir) {
            last_err = Some(format!("create_dir_all {}: {e}", dir.display()));
            continue;
        }
        let port_path = dir.join(PORT_FILE_NAME);
        let token_path = dir.join(TOKEN_FILE_NAME);
        if let Err(e) = fs::write(&port_path, port.to_string()) {
            last_err = Some(format!("write {}: {e}", port_path.display()));
            continue;
        }
        if let Err(e) = fs::write(&token_path, token) {
            last_err = Some(format!("write {}: {e}", token_path.display()));
            continue;
        }
        wrote_any = true;
    }

    if wrote_any {
        Ok(())
    } else {
        Err(last_err.unwrap_or_else(|| "No noven directories available to write API metadata".to_string()))
    }
}

fn strip_data_url_prefix(raw: &str) -> &str {
    let trimmed = raw.trim();
    if let Some(idx) = trimmed.find("base64,") {
        &trimmed[idx + 7..]
    } else {
        trimmed
    }
}

fn decode_image_to_png_data_url(bytes: &[u8]) -> Result<(String, u32, u32), String> {
    let img = image::load_from_memory(bytes)
        .map_err(|e| format!("Failed to decode image bytes: {e}"))?;
    let width = img.width();
    let height = img.height();

    let is_png = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()
        .and_then(|r| r.format())
        .map(|f| f == ImageFormat::Png)
        .unwrap_or(false);

    let png_bytes = if is_png {
        bytes.to_vec()
    } else {
        let mut out = Vec::new();
        img.write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
            .map_err(|e| format!("Failed to encode image as PNG: {e}"))?;
        out
    };

    let b64 = STANDARD.encode(&png_bytes);
    Ok((format!("data:image/png;base64,{b64}"), width, height))
}

fn ensure_parent_dir(path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create parent directory: {e}"))?;
    }
    Ok(())
}

async fn bearer_auth(
    State(state): State<PhotoApiState>,
    req: Request,
    next: Next,
) -> Response {
    let auth_header = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok());

    let provided = auth_header.and_then(|v| v.strip_prefix("Bearer ").map(str::trim));
    match provided {
        Some(tok) if tok == state.token => next.run(req).await,
        _ => json_error(StatusCode::UNAUTHORIZED, "Unauthorized: invalid or missing bearer token"),
    }
}

async fn handle_status(State(state): State<PhotoApiState>) -> Response {
    let active_document = state
        .active_doc
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let rmbg_model = bg_removal::rmbg_model_status();

    Json(json!({
        "app_name": "Noven Photo",
        "identifier": "app.noven.photo",
        "version": env!("CARGO_PKG_VERSION"),
        "source": "noven_photo",
        "api_port": state.port,
        "active_document": active_document,
        "rmbg_model": rmbg_model,
    }))
    .into_response()
}

async fn handle_recent() -> Response {
    let items = bridge::list_recent_files();
    Json(json!({ "items": items })).into_response()
}

async fn handle_open(
    State(state): State<PhotoApiState>,
    Json(body): Json<OpenRequest>,
) -> Response {
    let path = body.path.trim();
    if path.is_empty() {
        return json_error(StatusCode::BAD_REQUEST, "path cannot be empty");
    }

    if let Some(app) = &state.app_handle {
        focus_main_window(app);
        let _ = app.emit("photo:mcp-open", json!({ "path": path }));
    }

    Json(json!({ "ok": true, "path": path })).into_response()
}

async fn handle_new(
    State(state): State<PhotoApiState>,
    Json(body): Json<NewCanvasRequest>,
) -> Response {
    if body.width == 0 || body.height == 0 {
        return json_error(
            StatusCode::BAD_REQUEST,
            "width and height must be greater than zero",
        );
    }

    let payload = json!({
        "name": body.name.unwrap_or_else(|| "Untitled".to_string()),
        "width": body.width,
        "height": body.height,
        "bg": body.bg.unwrap_or_else(|| "transparent".to_string()),
        "projectId": body.project_id,
    });

    if let Some(app) = &state.app_handle {
        focus_main_window(app);
        let _ = app.emit("photo:mcp-new", payload.clone());
    }

    Json(json!({ "ok": true, "canvas": payload })).into_response()
}

async fn handle_insert_layer(
    State(state): State<PhotoApiState>,
    Json(body): Json<InsertLayerRequest>,
) -> Response {
    let raw_bytes = if let Some(path) = body.path.as_deref().map(str::trim).filter(|s| !s.is_empty())
    {
        match fs::read(path) {
            Ok(bytes) => bytes,
            Err(e) => return json_error(StatusCode::BAD_REQUEST, format!("Failed to read '{path}': {e}")),
        }
    } else if let Some(b64) = body
        .data_url
        .as_deref()
        .or(body.png_base64.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        match STANDARD.decode(strip_data_url_prefix(b64)) {
            Ok(bytes) => bytes,
            Err(e) => return json_error(StatusCode::BAD_REQUEST, format!("Invalid base64 image: {e}")),
        }
    } else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "Provide one of 'path', 'png_base64', or 'data_url'",
        );
    };

    let (data_url, width, height) = match decode_image_to_png_data_url(&raw_bytes) {
        Ok(res) => res,
        Err(e) => return json_error(StatusCode::BAD_REQUEST, e),
    };

    let layer_name = body
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Inserted Layer")
        .to_string();

    let event_payload = json!({
        "name": layer_name,
        "dataUrl": data_url,
        "width": width,
        "height": height,
        "x": body.x,
        "y": body.y,
    });

    if let Some(app) = &state.app_handle {
        focus_main_window(app);
        let _ = app.emit("photo:mcp-insert-layer", event_payload);
    }

    Json(json!({
        "ok": true,
        "name": layer_name,
        "width": width,
        "height": height,
        "x": body.x,
        "y": body.y,
    }))
    .into_response()
}

async fn handle_ai_health(body: Bytes) -> Response {
    let req: AiHealthRequest = if body.iter().all(|b| b.is_ascii_whitespace()) {
        AiHealthRequest::default()
    } else {
        match serde_json::from_slice(&body) {
            Ok(parsed) => parsed,
            Err(e) => return json_error(StatusCode::BAD_REQUEST, format!("Invalid JSON body: {e}")),
        }
    };

    match req.provider {
        Some(provider) => {
            let health: AiProviderHealth = ai_generator::check_provider_health(
                provider,
                req.endpoint_url,
                req.cli_binary_path,
            )
            .await;
            Json(json!({ "providers": [health] })).into_response()
        }
        None => {
            let providers = ai_generator::detect_local_providers().await;
            Json(json!({ "providers": providers })).into_response()
        }
    }
}

async fn handle_ai_generate(
    State(state): State<PhotoApiState>,
    Json(body): Json<AiGenerateApiRequest>,
) -> Response {
    let result = match ai_generator::generate_image(body.generator).await {
        Ok(res) => res,
        Err(err) => return json_error(StatusCode::BAD_GATEWAY, err),
    };

    let mut saved_path: Option<String> = None;
    if let Some(out_path) = body
        .output_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let png_bytes = match STANDARD.decode(&result.png_base64) {
            Ok(b) => b,
            Err(e) => {
                return json_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    format!("Failed to decode generated PNG: {e}"),
                )
            }
        };
        let path = Path::new(out_path);
        if let Err(e) = ensure_parent_dir(path) {
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, e);
        }
        if let Err(e) = fs::write(path, png_bytes) {
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Failed to write generated image to '{out_path}': {e}"),
            );
        }
        saved_path = Some(out_path.to_string());
    }

    let should_insert = body.insert_as_layer.unwrap_or(state.app_handle.is_some());
    if should_insert {
        if let Some(app) = &state.app_handle {
            let layer_name = body
                .layer_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("AI Layer")
                .to_string();
            focus_main_window(app);
            let _ = app.emit(
                "photo:mcp-insert-layer",
                json!({
                    "name": layer_name,
                    "dataUrl": result.data_url,
                    "width": result.width,
                    "height": result.height,
                    "x": 0,
                    "y": 0,
                }),
            );
        }
    }

    Json(json!({
        "ok": true,
        "output_path": saved_path,
        "inserted_as_layer": should_insert && state.app_handle.is_some(),
        "result": result,
    }))
    .into_response()
}

fn infer_format_from_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("webp") => "webp",
        Some("jpg") | Some("jpeg") => "jpg",
        Some("ico") => "ico",
        _ => "png",
    }
}

async fn handle_export(Json(body): Json<ExportApiRequest>) -> Response {
    let input_path = Path::new(body.input_path.trim());
    let output_path = Path::new(body.output_path.trim());
    if input_path.as_os_str().is_empty() || output_path.as_os_str().is_empty() {
        return json_error(
            StatusCode::BAD_REQUEST,
            "input_path and output_path cannot be empty",
        );
    }

    let reader = match ImageReader::open(input_path).and_then(|r| r.with_guessed_format()) {
        Ok(r) => r,
        Err(e) => {
            return json_error(
                StatusCode::BAD_REQUEST,
                format!("Failed to open '{}': {e}", input_path.display()),
            )
        }
    };

    let decoded = match reader.decode() {
        Ok(img) => img.to_rgba8(),
        Err(e) => {
            return json_error(
                StatusCode::BAD_REQUEST,
                format!("Failed to decode '{}': {e}", input_path.display()),
            )
        }
    };

    let (mut cur_w, mut cur_h) = decoded.dimensions();
    let mut buffer = decoded.into_raw();

    let target_w = body.width.unwrap_or(cur_w);
    let target_h = body.height.unwrap_or(cur_h);
    if target_w == 0 || target_h == 0 {
        return json_error(
            StatusCode::BAD_REQUEST,
            "target width and height must be greater than zero",
        );
    }

    if target_w != cur_w || target_h != cur_h {
        let mode = body.resampling.as_deref().unwrap_or("lanczos");
        match image_ops::resize_rgba(&buffer, cur_w, cur_h, target_w, target_h, mode) {
            Ok(resized) => {
                buffer = resized;
                cur_w = target_w;
                cur_h = target_h;
            }
            Err(e) => return json_error(StatusCode::BAD_REQUEST, e),
        }
    }

    let format = body
        .format
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| infer_format_from_path(output_path));

    let encoded = match image_ops::encode_rgba_to_format(&buffer, cur_w, cur_h, format, body.quality)
    {
        Ok(bytes) => bytes,
        Err(e) => return json_error(StatusCode::BAD_REQUEST, e),
    };

    if let Err(e) = ensure_parent_dir(output_path) {
        return json_error(StatusCode::INTERNAL_SERVER_ERROR, e);
    }
    if let Err(e) = fs::write(output_path, &encoded) {
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Failed to write '{}': {e}", output_path.display()),
        );
    }

    Json(json!({
        "ok": true,
        "output_path": output_path.to_string_lossy(),
        "width": cur_w,
        "height": cur_h,
        "format": format.to_ascii_lowercase(),
        "bytes_written": encoded.len(),
    }))
    .into_response()
}

pub fn build_photo_api_router(state: PhotoApiState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE]);

    Router::new()
        .route("/api/photo/status", get(handle_status))
        .route("/api/photo/recent", get(handle_recent))
        .route("/api/photo/open", post(handle_open))
        .route("/api/photo/new", post(handle_new))
        .route("/api/photo/insert-layer", post(handle_insert_layer))
        .route("/api/photo/ai/health", post(handle_ai_health))
        .route("/api/photo/ai/generate", post(handle_ai_generate))
        .route("/api/photo/export", post(handle_export))
        .layer(middleware::from_fn_with_state(state.clone(), bearer_auth))
        .layer(cors)
        .with_state(state)
}

pub async fn start_photo_api_server(app_handle: AppHandle, active_doc: SharedActiveDoc) {
    let noven_dirs = noven_core::paths::get_noven_dirs();
    let token = load_or_create_token_in_dirs(&noven_dirs);

    let listener = match TcpListener::bind(("127.0.0.1", DEFAULT_PHOTO_API_PORT)).await {
        Ok(l) => l,
        Err(_) => match TcpListener::bind(("127.0.0.1", 0)).await {
            Ok(l) => l,
            Err(e) => {
                eprintln!("[noven-photo] failed to bind local API server: {e}");
                return;
            }
        },
    };

    let port = match listener.local_addr() {
        Ok(addr) => addr.port(),
        Err(e) => {
            eprintln!("[noven-photo] failed to read API server address: {e}");
            return;
        }
    };

    if let Err(e) = persist_api_metadata_in_dirs(&noven_dirs, port, &token) {
        eprintln!("[noven-photo] warning: failed to write API metadata: {e}");
    }

    let state = PhotoApiState {
        token,
        port,
        active_doc,
        app_handle: Some(app_handle),
    };

    let router = build_photo_api_router(state);
    if let Err(e) = axum::serve(listener, router).await {
        eprintln!("[noven-photo] local API server terminated: {e}");
    }
}

#[tauri::command]
pub fn update_photo_active_document(
    state: tauri::State<'_, SharedActiveDoc>,
    summary: Option<PhotoActiveDocSummary>,
) {
    let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
    *guard = summary;
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::Client;
    use serde_json::Value;

    async fn spawn_api_server(token: &str, active_doc: SharedActiveDoc) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let state = PhotoApiState {
            token: token.to_string(),
            port: addr.port(),
            active_doc,
            app_handle: None,
        };
        let router = build_photo_api_router(state);
        tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });
        format!("http://{addr}")
    }

    fn make_png_bytes(width: u32, height: u32) -> Vec<u8> {
        let img = image::RgbaImage::from_pixel(width, height, image::Rgba([99, 102, 241, 255]));
        let mut out = Vec::new();
        img.write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
            .unwrap();
        out
    }

    #[test]
    fn test_persist_and_reuse_token_in_explicit_dir() {
        let dir = std::env::temp_dir().join(format!("noven_photo_api_meta_{}", Uuid::new_v4()));
        let dirs = vec![dir.clone()];

        let token1 = load_or_create_token_in_dirs(&dirs);
        assert!(token1.starts_with("noven_photo_"));
        persist_api_metadata_in_dirs(&dirs, 48903, &token1).unwrap();

        let token2 = load_or_create_token_in_dirs(&dirs);
        assert_eq!(token1, token2);
        assert_eq!(
            fs::read_to_string(dir.join(PORT_FILE_NAME)).unwrap(),
            "48903"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn test_api_auth_status_recent_insert_and_ai_health() {
        let token = "noven_photo_testtoken123";
        let active_doc: SharedActiveDoc = Arc::new(Mutex::new(Some(PhotoActiveDocSummary {
            id: "doc-1".to_string(),
            name: "icon.nvphoto".to_string(),
            path: None,
            width: 256,
            height: 256,
            layer_count: 2,
            active_layer_id: Some("layer-1".to_string()),
            dirty: true,
        })));

        let base_url = spawn_api_server(token, active_doc).await;
        let client = Client::new();

        // Missing auth -> 401
        let unauth = client
            .get(format!("{base_url}/api/photo/status"))
            .send()
            .await
            .unwrap();
        assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

        // Wrong token -> 401
        let wrong = client
            .get(format!("{base_url}/api/photo/status"))
            .bearer_auth("wrong-token")
            .send()
            .await
            .unwrap();
        assert_eq!(wrong.status(), StatusCode::UNAUTHORIZED);

        // Status -> 200 with active_document + rmbg_model
        let status_resp = client
            .get(format!("{base_url}/api/photo/status"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap();
        assert_eq!(status_resp.status(), StatusCode::OK);
        let status_json: Value = status_resp.json().await.unwrap();
        assert_eq!(status_json["app_name"], "Noven Photo");
        assert_eq!(status_json["source"], "noven_photo");
        assert_eq!(status_json["active_document"]["name"], "icon.nvphoto");
        assert!(status_json["rmbg_model"]["modelName"].is_string());

        // Recent -> 200
        let recent_resp = client
            .get(format!("{base_url}/api/photo/recent"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap();
        assert_eq!(recent_resp.status(), StatusCode::OK);
        let recent_json: Value = recent_resp.json().await.unwrap();
        assert!(recent_json["items"].is_array());

        // Insert layer -> 200 with measured dimensions
        let png_b64 = STANDARD.encode(make_png_bytes(32, 16));
        let insert_resp = client
            .post(format!("{base_url}/api/photo/insert-layer"))
            .bearer_auth(token)
            .json(&json!({
                "name": "Generated Badge",
                "png_base64": png_b64,
                "x": 10,
                "y": 20
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(insert_resp.status(), StatusCode::OK);
        let insert_json: Value = insert_resp.json().await.unwrap();
        assert_eq!(insert_json["ok"], true);
        assert_eq!(insert_json["width"], 32);
        assert_eq!(insert_json["height"], 16);
        assert_eq!(insert_json["name"], "Generated Badge");

        // AI health with closed port -> 200 with reachable=false
        let health_resp = client
            .post(format!("{base_url}/api/photo/ai/health"))
            .bearer_auth(token)
            .json(&json!({
                "provider": "a1111",
                "endpoint_url": "http://127.0.0.1:1"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(health_resp.status(), StatusCode::OK);
        let health_json: Value = health_resp.json().await.unwrap();
        assert_eq!(health_json["providers"][0]["provider"], "a1111");
        assert_eq!(health_json["providers"][0]["reachable"], false);
    }
}
