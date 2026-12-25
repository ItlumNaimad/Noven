pub mod models;
pub mod security;
pub mod store;

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use models::{
    ListParams, PackageDetail, PackageSummary, PublishRequest, RatingInput, SearchParams,
};
pub use security::{
    is_valid_ed25519_signature, is_valid_package_id, is_valid_semver, scan_publish_request,
    validate_package_manifest, DefaultSignatureVerifier, SignatureMetadata, SignatureVerifier,
};
use serde::Serialize;
use std::sync::Arc;
pub use store::{
    compute_etag, if_none_match_matches, DownloadOutcome, InMemoryPackageStore, MarketplaceStore,
    PackageStore, StoreFuture,
};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum MarketplaceError {
    #[error("Validation error: {0}")]
    Validation(String),
    #[error("Security policy violation: {0}")]
    SecurityViolation(String),
    #[error("Signature verification failed: {0}")]
    InvalidSignature(String),
    #[error("Package or version not found: {0}")]
    NotFound(String),
    #[error("Conflict: {0}")]
    Conflict(String),
}

#[derive(Serialize)]
struct ErrorBody {
    error: String,
    code: &'static str,
}

impl IntoResponse for MarketplaceError {
    fn into_response(self) -> Response {
        let (status, code) = match &self {
            MarketplaceError::Validation(_) => (StatusCode::BAD_REQUEST, "VALIDATION_ERROR"),
            MarketplaceError::SecurityViolation(_) => {
                (StatusCode::UNPROCESSABLE_ENTITY, "SECURITY_VIOLATION")
            }
            MarketplaceError::InvalidSignature(_) => {
                (StatusCode::UNPROCESSABLE_ENTITY, "INVALID_SIGNATURE")
            }
            MarketplaceError::NotFound(_) => (StatusCode::NOT_FOUND, "NOT_FOUND"),
            MarketplaceError::Conflict(_) => (StatusCode::CONFLICT, "CONFLICT"),
        };
        let body = ErrorBody {
            error: self.to_string(),
            code,
        };
        (status, Json(body)).into_response()
    }
}

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<dyn PackageStore>,
    pub verifier: Arc<dyn SignatureVerifier>,
}

impl AppState {
    pub fn in_memory() -> Self {
        Self {
            store: Arc::new(MarketplaceStore::with_tier1_defaults()),
            verifier: Arc::new(DefaultSignatureVerifier),
        }
    }
}

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
    service: &'static str,
}

async fn health_handler() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        service: "noven-marketplace-api",
    })
}

async fn list_packages_handler(
    State(state): State<AppState>,
    Query(params): Query<ListParams>,
) -> Result<Json<Vec<PackageSummary>>, MarketplaceError> {
    let items = state.store.list_packages(params.kind, params.verified).await?;
    Ok(Json(items))
}

async fn search_packages_handler(
    State(state): State<AppState>,
    Query(params): Query<SearchParams>,
) -> Result<Json<Vec<PackageSummary>>, MarketplaceError> {
    let q = params.q.unwrap_or_default();
    let items = state
        .store
        .search_packages(&q, params.kind, params.verified)
        .await?;
    Ok(Json(items))
}

async fn get_package_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<PackageDetail>, MarketplaceError> {
    let detail = state.store.get_package(&id).await?;
    Ok(Json(detail))
}

async fn download_version_handler(
    State(state): State<AppState>,
    Path((id, ver)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Response, MarketplaceError> {
    let if_none_match = headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok());

    match state.store.download_version(&id, &ver, if_none_match).await? {
        DownloadOutcome::NotModified { etag } => {
            let mut resp = StatusCode::NOT_MODIFIED.into_response();
            if let Ok(val) = HeaderValue::from_str(&etag) {
                resp.headers_mut().insert(header::ETAG, val);
            }
            Ok(resp)
        }
        DownloadOutcome::Content { response, etag } => {
            let mut resp = (StatusCode::OK, Json(response)).into_response();
            if let Ok(val) = HeaderValue::from_str(&etag) {
                resp.headers_mut().insert(header::ETAG, val);
            }
            Ok(resp)
        }
    }
}

async fn rate_package_handler(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(input): Json<RatingInput>,
) -> Result<Json<PackageSummary>, MarketplaceError> {
    let updated = state.store.rate_package(&id, input).await?;
    Ok(Json(updated))
}

async fn publish_handler(
    State(state): State<AppState>,
    Json(req): Json<PublishRequest>,
) -> Result<(StatusCode, Json<PackageDetail>), MarketplaceError> {
    scan_publish_request(&req)?;
    let trust_status = state.verifier.verify(&SignatureMetadata {
        package_id: &req.manifest.id,
        version: &req.manifest.version,
        sha256: &req.sha256,
        ed25519_signature: &req.ed25519_signature,
        public_key_id: &req.public_key_id,
        artifact_payload: &req.artifact_payload,
    })?;

    let detail = state.store.publish_package(req, trust_status).await?;
    Ok((StatusCode::CREATED, Json(detail)))
}

pub fn create_router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health_handler))
        .route("/v1/packages", get(list_packages_handler))
        .route("/v1/search", get(search_packages_handler))
        .route("/v1/packages/:id", get(get_package_handler))
        .route(
            "/v1/packages/:id/versions/:ver/download",
            get(download_version_handler),
        )
        .route("/v1/packages/:id/ratings", post(rate_package_handler))
        .route("/v1/publish", post(publish_handler))
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{DownloadResponse, NvPkgManifest, PackageKind, PackageTrustStatus};
    use tokio::net::TcpListener;

    fn sample_valid_theme_manifest() -> NvPkgManifest {
        NvPkgManifest {
            id: "obsidian-neon".to_string(),
            name: "Obsidian Neon".to_string(),
            version: "1.2.0".to_string(),
            author: "damian".to_string(),
            description: "High contrast dark theme".to_string(),
            tags: vec!["dark".to_string(), "neon".to_string(), "cyber".to_string()],
            kind: PackageKind::Theme,
            entry_paths: vec!["themes/obsidian-neon.nvtheme".to_string()],
            permissions: vec!["theme:apply".to_string()],
            wasm_permissions: vec![],
            nvtheme: Some(serde_json::json!({
                "schema_version": 1,
                "id": "obsidian-neon",
                "name": "Obsidian Neon",
                "variant": "dark",
                "ui_tokens": {
                    "--bg-primary": "#0a0a10",
                    "--accent": "#6366f1"
                },
                "syntax_tokens": {
                    "nvt.directive": "#818cf8"
                }
            })),
        }
    }

    fn sample_publish_req(manifest: NvPkgManifest, key_id: &str) -> PublishRequest {
        PublishRequest {
            manifest,
            sha256: "0".repeat(64),
            ed25519_signature: "1".repeat(128),
            public_key_id: key_id.to_string(),
            artifact_payload: "{\"theme\":true}".to_string(),
        }
    }

    async fn spawn_test_server() -> (String, tokio::task::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let router = create_router(AppState::in_memory());
        let handle = tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });
        (format!("http://{addr}"), handle)
    }

    #[test]
    fn test_manifest_validation_rejects_traversal_absolute_semver_and_exec() {
        let valid = sample_valid_theme_manifest();
        assert!(validate_package_manifest(&valid).is_ok());

        for bad_path in [
            "../../etc/passwd",
            "themes/../../secret.json",
            "C:\\Windows\\System32\\cmd.exe",
            "/usr/local/bin/evil",
            "\\server\\share\\file",
            "themes/evil\0.nvtheme",
        ] {
            let mut m = valid.clone();
            m.entry_paths = vec![bad_path.to_string()];
            assert!(
                matches!(
                    validate_package_manifest(&m),
                    Err(MarketplaceError::SecurityViolation(_))
                ),
                "expected rejection for path '{bad_path}'"
            );
        }

        for exec_path in [
            "bin/hook.js",
            "src/index.mjs",
            "scripts/install.cjs",
            "scripts/setup.sh",
            "tools/run.ps1",
            "tools/run.bat",
            "native/plugin.exe",
            "native/lib.dll",
            "native/lib.so",
            "native/lib.dylib",
        ] {
            let mut m = valid.clone();
            m.entry_paths = vec![exec_path.to_string()];
            assert!(
                matches!(
                    validate_package_manifest(&m),
                    Err(MarketplaceError::SecurityViolation(_))
                ),
                "expected rejection for executable path '{exec_path}'"
            );
        }

        let mut bad_semver = valid.clone();
        bad_semver.version = "v1.0".to_string();
        assert!(matches!(
            validate_package_manifest(&bad_semver),
            Err(MarketplaceError::Validation(_))
        ));

        let mut bad_id = valid;
        bad_id.id = "../evil".to_string();
        assert!(matches!(
            validate_package_manifest(&bad_id),
            Err(MarketplaceError::Validation(_))
        ));
    }

    #[test]
    fn test_security_scan_rejects_css_injection_and_wasm_permission_violations() {
        let base = sample_valid_theme_manifest();

        for bad_value in [
            "url(https://evil.example/leak.png)",
            "URL (data:image/svg+xml,evil)",
            "@import 'https://evil.example/x.css';",
            "expression(alert(1))",
            "expression (alert(1))",
            "<script>alert(1)</script>",
            "javascript:alert(1)",
            "behavior:url(evil.htc)",
        ] {
            let mut m = base.clone();
            m.nvtheme = Some(serde_json::json!({
                "schema_version": 1,
                "id": "obsidian-neon",
                "name": "Evil Theme",
                "variant": "dark",
                "ui_tokens": {
                    "--bg-primary": bad_value
                }
            }));
            assert!(
                matches!(
                    validate_package_manifest(&m),
                    Err(MarketplaceError::SecurityViolation(_))
                ),
                "expected rejection for CSS payload '{bad_value}'"
            );
        }

        // Unknown permission in manifest
        let mut unknown_perm = base.clone();
        unknown_perm.permissions = vec!["root:all".to_string()];
        assert!(matches!(
            validate_package_manifest(&unknown_perm),
            Err(MarketplaceError::SecurityViolation(_))
        ));

        // Undeclared WASM permission in manifest
        let mut undeclared_wasm = base.clone();
        undeclared_wasm.wasm_permissions = vec!["fs:read".to_string()];
        assert!(matches!(
            validate_package_manifest(&undeclared_wasm),
            Err(MarketplaceError::SecurityViolation(_))
        ));

        // Declared WASM permission passes
        let mut declared_wasm = base.clone();
        declared_wasm.permissions = vec!["theme:apply".to_string(), "wasm:clock".to_string()];
        declared_wasm.wasm_permissions = vec!["wasm:clock".to_string()];
        assert!(validate_package_manifest(&declared_wasm).is_ok());

        // Undeclared WASM permission inside artifact_payload JSON
        let mut payload_req = sample_publish_req(base, "community-1");
        payload_req.artifact_payload = r#"{"wasm_permissions":["net:localhost"]}"#.to_string();
        assert!(matches!(
            scan_publish_request(&payload_req),
            Err(MarketplaceError::SecurityViolation(_))
        ));
    }

    #[test]
    fn test_signature_verifier_validates_ed25519_format_and_trust_status() {
        let verifier = DefaultSignatureVerifier;

        // Invalid SHA-256
        let bad_sha = SignatureMetadata {
            package_id: "demo-pack",
            version: "1.0.0",
            sha256: "not-a-hash",
            ed25519_signature: &"a".repeat(128),
            public_key_id: "noven-verified-1",
            artifact_payload: "{}",
        };
        assert!(matches!(
            verifier.verify(&bad_sha),
            Err(MarketplaceError::InvalidSignature(_))
        ));

        // Too-short hex signature (only 32 bytes instead of 64 bytes)
        let short_sig = SignatureMetadata {
            sha256: &"f".repeat(64),
            ed25519_signature: &"e".repeat(64),
            ..bad_sha
        };
        assert!(matches!(
            verifier.verify(&short_sig),
            Err(MarketplaceError::InvalidSignature(_))
        ));

        // Valid hex Ed25519 signature + verified key
        let verified_ok = SignatureMetadata {
            package_id: "demo-pack",
            version: "1.0.0",
            sha256: &"f".repeat(64),
            ed25519_signature: &"e".repeat(128),
            public_key_id: "noven-verified-1",
            artifact_payload: "{}",
        };
        assert_eq!(
            verifier.verify(&verified_ok).unwrap(),
            PackageTrustStatus::Verified
        );

        // Valid base64 Ed25519 signature (88 chars with ==) + community key
        let b64_sig = format!("{}==", "A".repeat(86));
        let community_ok = SignatureMetadata {
            ed25519_signature: &b64_sig,
            public_key_id: "community-key-42",
            ..verified_ok
        };
        assert_eq!(
            verifier.verify(&community_ok).unwrap(),
            PackageTrustStatus::Community
        );

        // Malformed public_key_id
        let bad_key = SignatureMetadata {
            public_key_id: "bad key with spaces",
            ..verified_ok
        };
        assert!(matches!(
            verifier.verify(&bad_key),
            Err(MarketplaceError::InvalidSignature(_))
        ));
    }

    #[tokio::test]
    async fn test_etag_and_304_not_modified_and_atomic_downloads() {
        let (base, server_handle) = spawn_test_server().await;
        let client = reqwest::Client::new();

        let dl_url = format!("{base}/v1/packages/noven.pack.godot-csharp/versions/1.0.0/download");

        // First download returns 200 with deterministic ETag and increments counter to 1
        let r1 = client.get(&dl_url).send().await.unwrap();
        assert_eq!(r1.status(), reqwest::StatusCode::OK);
        let etag1 = r1
            .headers()
            .get(header::ETAG)
            .unwrap()
            .to_str()
            .unwrap()
            .to_string();
        let body1: DownloadResponse = r1.json().await.unwrap();
        assert_eq!(body1.downloads, 1);

        // Conditional request with matching If-None-Match returns 304 and does NOT increment
        let r304 = client
            .get(&dl_url)
            .header(header::IF_NONE_MATCH, &etag1)
            .send()
            .await
            .unwrap();
        assert_eq!(r304.status(), reqwest::StatusCode::NOT_MODIFIED);
        assert_eq!(
            r304.headers().get(header::ETAG).unwrap().to_str().unwrap(),
            etag1
        );

        // Weak ETag format also matches -> 304
        let r304_weak = client
            .get(&dl_url)
            .header(header::IF_NONE_MATCH, format!("W/{etag1}"))
            .send()
            .await
            .unwrap();
        assert_eq!(r304_weak.status(), reqwest::StatusCode::NOT_MODIFIED);

        // 20 concurrent downloads produce exact final count of 21 (1 + 20)
        let mut tasks = Vec::new();
        for _ in 0..20 {
            let c = client.clone();
            let u = dl_url.clone();
            tasks.push(tokio::spawn(async move {
                let resp = c.get(&u).send().await.unwrap();
                assert_eq!(resp.status(), reqwest::StatusCode::OK);
                let d: DownloadResponse = resp.json().await.unwrap();
                d.downloads
            }));
        }
        let mut seen = Vec::new();
        for t in tasks {
            seen.push(t.await.unwrap());
        }
        seen.sort();
        let expected: Vec<u64> = (2..=21).collect();
        assert_eq!(seen, expected);

        let detail: PackageDetail = client
            .get(format!("{base}/v1/packages/noven.pack.godot-csharp"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(detail.summary.downloads, 21);

        server_handle.abort();
    }

    #[tokio::test]
    async fn test_marketplace_router_end_to_end() {
        let (base, server_handle) = spawn_test_server().await;
        let client = reqwest::Client::new();

        // 1. Health check
        let health = client.get(format!("{base}/health")).send().await.unwrap();
        assert_eq!(health.status(), reqwest::StatusCode::OK);

        // 2. List seeded Tier-1 packages & filter by kind / verified
        let list: Vec<PackageSummary> = client
            .get(format!("{base}/v1/packages"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(list.iter().any(|p| p.id == "noven.pack.godot-csharp"));

        let verified_only: Vec<PackageSummary> = client
            .get(format!("{base}/v1/packages?verified=true"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(verified_only.len(), 3);

        // 3. Publish a valid community theme package
        let pub_resp = client
            .post(format!("{base}/v1/publish"))
            .json(&sample_publish_req(
                sample_valid_theme_manifest(),
                "community-author-1",
            ))
            .send()
            .await
            .unwrap();
        assert_eq!(pub_resp.status(), reqwest::StatusCode::CREATED);
        let published: PackageDetail = pub_resp.json().await.unwrap();
        assert_eq!(published.summary.trust_status, PackageTrustStatus::Community);

        // Duplicate version publish returns 409 Conflict
        let dup_resp = client
            .post(format!("{base}/v1/publish"))
            .json(&sample_publish_req(
                sample_valid_theme_manifest(),
                "community-author-1",
            ))
            .send()
            .await
            .unwrap();
        assert_eq!(dup_resp.status(), reqwest::StatusCode::CONFLICT);

        // Publish with CSS injection rejected with 422 Unprocessable Entity
        let mut bad_theme = sample_valid_theme_manifest();
        bad_theme.id = "evil-theme".to_string();
        bad_theme.nvtheme = Some(serde_json::json!({
            "schema_version": 1,
            "id": "evil-theme",
            "variant": "dark",
            "ui_tokens": { "--bg": "@import 'https://evil.test/a.css';" }
        }));
        let bad_resp = client
            .post(format!("{base}/v1/publish"))
            .json(&sample_publish_req(bad_theme, "community-author-1"))
            .send()
            .await
            .unwrap();
        assert_eq!(bad_resp.status(), reqwest::StatusCode::UNPROCESSABLE_ENTITY);

        // Publish with JS entrypoint rejected with 422 Unprocessable Entity
        let mut js_pkg = sample_valid_theme_manifest();
        js_pkg.id = "evil-js-theme".to_string();
        js_pkg.entry_paths = vec!["themes/inject.js".to_string()];
        let js_resp = client
            .post(format!("{base}/v1/publish"))
            .json(&sample_publish_req(js_pkg, "noven-verified-1"))
            .send()
            .await
            .unwrap();
        assert_eq!(js_resp.status(), reqwest::StatusCode::UNPROCESSABLE_ENTITY);

        // Filter by kind=theme and verified=false
        let themes: Vec<PackageSummary> = client
            .get(format!("{base}/v1/packages?kind=theme&verified=false"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(themes.len(), 1);
        assert_eq!(themes[0].id, "obsidian-neon");

        // 4. Search across id/name/description/tags (case-insensitive)
        let found: Vec<PackageSummary> = client
            .get(format!("{base}/v1/search?q=OBSIDIAN"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].id, "obsidian-neon");

        let by_tag: Vec<PackageSummary> = client
            .get(format!("{base}/v1/search?q=CYBER"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(by_tag.len(), 1);
        assert_eq!(by_tag[0].id, "obsidian-neon");

        // 5. Get package detail & download version
        let dl: DownloadResponse = client
            .get(format!(
                "{base}/v1/packages/obsidian-neon/versions/1.2.0/download"
            ))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(dl.downloads, 1);

        // 6. Rating validation: 0 and 6 rejected with 400 Bad Request
        for invalid_score in [0, 6] {
            let err_resp = client
                .post(format!("{base}/v1/packages/obsidian-neon/ratings"))
                .json(&RatingInput {
                    score: invalid_score,
                    review: None,
                    author: "tester".to_string(),
                })
                .send()
                .await
                .unwrap();
            assert_eq!(err_resp.status(), reqwest::StatusCode::BAD_REQUEST);
        }

        // Valid ratings recalculate average accurately
        let r1: PackageSummary = client
            .post(format!("{base}/v1/packages/obsidian-neon/ratings"))
            .json(&RatingInput {
                score: 4,
                review: Some("Clean contrast".to_string()),
                author: "qodex".to_string(),
            })
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(r1.rating_count, 1);
        assert!((r1.average_rating - 4.0).abs() < f64::EPSILON);

        let r2: PackageSummary = client
            .post(format!("{base}/v1/packages/obsidian-neon/ratings"))
            .json(&RatingInput {
                score: 2,
                review: Some("Too bright".to_string()),
                author: "reviewer".to_string(),
            })
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(r2.rating_count, 2);
        assert!((r2.average_rating - 3.0).abs() < f64::EPSILON);

        server_handle.abort();
    }
}
