pub mod models;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::Utc;
use models::{
    DownloadResponse, NvPkgManifest, PackageDetail, PackageKind, PackageSummary,
    PackageTrustStatus, PackageVersion, PublishRequest, RatingInput, SearchParams,
};
use serde::Serialize;
use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use thiserror::Error;
use tokio::sync::RwLock;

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

pub fn is_valid_package_id(id: &str) -> bool {
    let trimmed = id.trim();
    if trimmed.len() < 3 || trimmed.len() > 64 || trimmed.contains("..") {
        return false;
    }
    let mut chars = trimmed.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_ascii_alphanumeric() {
        return false;
    }
    trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

pub fn is_valid_semver(version: &str) -> bool {
    let core = version
        .split(['-', '+'])
        .next()
        .unwrap_or_default();
    let parts: Vec<&str> = core.split('.').collect();
    if parts.len() != 3 {
        return false;
    }
    parts
        .iter()
        .all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
}

fn contains_path_traversal_or_absolute(raw_path: &str) -> bool {
    let p = raw_path.trim();
    if p.is_empty() || p.contains('\0') {
        return true;
    }
    if p.starts_with('/') || p.starts_with('\\') {
        return true;
    }
    let bytes = p.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return true;
    }
    p.split(['/', '\\']).any(|seg| seg == "..")
}

fn contains_unsafe_css(raw: &str) -> Option<&'static str> {
    let lower = raw.to_ascii_lowercase();
    if lower.contains("url(") || lower.contains("url (") {
        return Some("url(");
    }
    if lower.contains("<script") {
        return Some("<script");
    }
    if lower.contains("expression(") || lower.contains("expression (") {
        return Some("expression(");
    }
    if lower.contains("@import") {
        return Some("@import");
    }
    if lower.contains("javascript:") {
        return Some("javascript:");
    }
    None
}

fn validate_nvtheme_payload(value: &serde_json::Value) -> Result<(), MarketplaceError> {
    let obj = value.as_object().ok_or_else(|| {
        MarketplaceError::Validation("nvtheme payload must be a JSON object".to_string())
    })?;

    let schema_ver = obj
        .get("schema_version")
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    if schema_ver != 1 {
        return Err(MarketplaceError::Validation(format!(
            "Unsupported nvtheme schema_version: {schema_ver} (expected 1)"
        )));
    }

    let theme_id = obj
        .get("id")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    if !is_valid_package_id(theme_id) {
        return Err(MarketplaceError::Validation(
            "nvtheme.id must be a valid slug identifier".to_string(),
        ));
    }

    let variant = obj
        .get("variant")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    if !matches!(variant, "dark" | "light" | "midnight" | "high-contrast") {
        return Err(MarketplaceError::Validation(format!(
            "Unsupported nvtheme variant: '{variant}'"
        )));
    }

    for section in ["ui_tokens", "syntax_tokens", "terminal_ansi", "icon_overrides"] {
        if let Some(map_val) = obj.get(section) {
            let map = map_val.as_object().ok_or_else(|| {
                MarketplaceError::Validation(format!("nvtheme.{section} must be a key-value map"))
            })?;
            for (k, v) in map {
                let s = v.as_str().ok_or_else(|| {
                    MarketplaceError::Validation(format!(
                        "nvtheme.{section}.{k} must be a string"
                    ))
                })?;
                if let Some(pattern) = contains_unsafe_css(k).or_else(|| contains_unsafe_css(s)) {
                    return Err(MarketplaceError::SecurityViolation(format!(
                        "Unsafe CSS token '{pattern}' detected in nvtheme.{section}.{k}"
                    )));
                }
            }
        }
    }

    Ok(())
}

pub fn validate_package_manifest(manifest: &NvPkgManifest) -> Result<(), MarketplaceError> {
    if !is_valid_package_id(&manifest.id) {
        return Err(MarketplaceError::Validation(format!(
            "Invalid package id '{}'",
            manifest.id
        )));
    }
    if manifest.name.trim().is_empty() {
        return Err(MarketplaceError::Validation(
            "Package name must not be empty".to_string(),
        ));
    }
    if manifest.author.trim().is_empty() {
        return Err(MarketplaceError::Validation(
            "Package author must not be empty".to_string(),
        ));
    }
    if !is_valid_semver(&manifest.version) {
        return Err(MarketplaceError::Validation(format!(
            "Invalid semver version '{}'",
            manifest.version
        )));
    }

    for entry in &manifest.entry_paths {
        if contains_path_traversal_or_absolute(entry) {
            return Err(MarketplaceError::SecurityViolation(format!(
                "Disallowed entry path '{entry}' (path traversal or absolute path)"
            )));
        }
    }

    for perm in &manifest.permissions {
        if perm.trim().is_empty() || perm.contains("..") {
            return Err(MarketplaceError::SecurityViolation(format!(
                "Invalid permission declaration '{perm}'"
            )));
        }
    }

    if manifest.kind == PackageKind::Theme {
        let theme = manifest.nvtheme.as_ref().ok_or_else(|| {
            MarketplaceError::Validation("Theme packages must include an nvtheme payload".to_string())
        })?;
        validate_nvtheme_payload(theme)?;
    } else if let Some(theme) = &manifest.nvtheme {
        validate_nvtheme_payload(theme)?;
    }

    Ok(())
}

pub struct SignatureMetadata<'a> {
    pub package_id: &'a str,
    pub version: &'a str,
    pub sha256: &'a str,
    pub ed25519_signature: &'a str,
    pub public_key_id: &'a str,
    pub artifact_payload: &'a str,
}

pub trait SignatureVerifier: Send + Sync {
    fn verify(&self, meta: &SignatureMetadata<'_>) -> Result<PackageTrustStatus, MarketplaceError>;
}

#[derive(Default)]
pub struct DefaultSignatureVerifier;

impl SignatureVerifier for DefaultSignatureVerifier {
    fn verify(&self, meta: &SignatureMetadata<'_>) -> Result<PackageTrustStatus, MarketplaceError> {
        let sha = meta.sha256.trim();
        if sha.len() != 64 || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(MarketplaceError::InvalidSignature(
                "sha256 must be a 64-character hex digest".to_string(),
            ));
        }

        let sig = meta.ed25519_signature.trim();
        if sig.len() < 64 {
            return Err(MarketplaceError::InvalidSignature(
                "ed25519_signature must be at least 64 characters".to_string(),
            ));
        }

        let key_id = meta.public_key_id.trim();
        if key_id.is_empty() {
            return Err(MarketplaceError::InvalidSignature(
                "public_key_id must not be empty".to_string(),
            ));
        }

        if meta.artifact_payload.is_empty() {
            return Err(MarketplaceError::InvalidSignature(
                "artifact_payload must not be empty".to_string(),
            ));
        }

        if key_id.starts_with("noven-verified-") {
            Ok(PackageTrustStatus::Verified)
        } else {
            Ok(PackageTrustStatus::Community)
        }
    }
}

pub type StoreFuture<'a, T> = Pin<Box<dyn Future<Output = Result<T, MarketplaceError>> + Send + 'a>>;

pub trait PackageStore: Send + Sync {
    fn list_packages(&self) -> StoreFuture<'_, Vec<PackageSummary>>;
    fn search_packages<'a>(
        &'a self,
        query: &'a str,
        kind: Option<PackageKind>,
    ) -> StoreFuture<'a, Vec<PackageSummary>>;
    fn get_package<'a>(&'a self, id: &'a str) -> StoreFuture<'a, PackageDetail>;
    fn download_version<'a>(
        &'a self,
        id: &'a str,
        version: &'a str,
    ) -> StoreFuture<'a, DownloadResponse>;
    fn rate_package<'a>(
        &'a self,
        id: &'a str,
        rating: RatingInput,
    ) -> StoreFuture<'a, PackageSummary>;
    fn publish_package(
        &self,
        req: PublishRequest,
        trust_status: PackageTrustStatus,
    ) -> StoreFuture<'_, PackageDetail>;
}

struct StoredPackage {
    detail: PackageDetail,
    ratings: Vec<RatingInput>,
}

#[derive(Default)]
pub struct InMemoryPackageStore {
    packages: RwLock<HashMap<String, StoredPackage>>,
}

impl InMemoryPackageStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_tier1_defaults() -> Self {
        let mut map = HashMap::new();
        let now = Utc::now().to_rfc3339();
        let seed = [
            (
                "noven.pack.godot-csharp",
                "Godot & C# Pack",
                "Noven Team",
                "GDScript (TcpClient :6005) & C# (csharp-ls) support for Noven IDE",
                PackageKind::LanguagePack,
                vec!["lsp:tcp:127.0.0.1:6005".to_string(), "dap:tcp:127.0.0.1:6006".to_string()],
            ),
            (
                "noven.pack.cpp-cmake",
                "C/C++ & CMake Pack",
                "Noven Team",
                "clangd, lldb-dap, and compile_commands.json generator",
                PackageKind::LanguagePack,
                vec!["lsp:stdio:clangd".to_string(), "dap:stdio:lldb-dap".to_string()],
            ),
            (
                "noven.pack.go-devops",
                "Go & DevOps Pack",
                "Noven Team",
                "gopls, dlv dap, YAML SchemaStore, and SQLite RO inspector",
                PackageKind::LanguagePack,
                vec!["lsp:stdio:gopls".to_string(), "dap:stdio:dlv".to_string()],
            ),
        ];

        for (id, name, author, desc, kind, perms) in seed {
            let summary = PackageSummary {
                id: id.to_string(),
                name: name.to_string(),
                author: author.to_string(),
                description: desc.to_string(),
                kind,
                latest_version: "1.0.0".to_string(),
                trust_status: PackageTrustStatus::Verified,
                downloads: 0,
                average_rating: 5.0,
                rating_count: 1,
            };
            let version = PackageVersion {
                version: "1.0.0".to_string(),
                sha256: "a".repeat(64),
                ed25519_signature: "b".repeat(128),
                public_key_id: "noven-verified-root".to_string(),
                artifact_payload: format!("{{\"id\":\"{id}\"}}"),
                published_at: now.clone(),
            };
            map.insert(
                id.to_string(),
                StoredPackage {
                    detail: PackageDetail {
                        summary,
                        versions: vec![version],
                        permissions: perms,
                    },
                    ratings: vec![RatingInput {
                        score: 5,
                        review: Some("Official Tier-1 Pack".to_string()),
                        author: "noven-team".to_string(),
                    }],
                },
            );
        }

        Self {
            packages: RwLock::new(map),
        }
    }
}

impl PackageStore for InMemoryPackageStore {
    fn list_packages(&self) -> StoreFuture<'_, Vec<PackageSummary>> {
        Box::pin(async move {
            let guard = self.packages.read().await;
            let mut items: Vec<PackageSummary> =
                guard.values().map(|p| p.detail.summary.clone()).collect();
            items.sort_by(|a, b| a.id.cmp(&b.id));
            Ok(items)
        })
    }

    fn search_packages<'a>(
        &'a self,
        query: &'a str,
        kind: Option<PackageKind>,
    ) -> StoreFuture<'a, Vec<PackageSummary>> {
        Box::pin(async move {
            let needle = query.trim().to_ascii_lowercase();
            let guard = self.packages.read().await;
            let mut items: Vec<PackageSummary> = guard
                .values()
                .map(|p| &p.detail.summary)
                .filter(|s| kind.is_none() || kind == Some(s.kind))
                .filter(|s| {
                    needle.is_empty()
                        || s.id.to_ascii_lowercase().contains(&needle)
                        || s.name.to_ascii_lowercase().contains(&needle)
                        || s.description.to_ascii_lowercase().contains(&needle)
                        || s.author.to_ascii_lowercase().contains(&needle)
                })
                .cloned()
                .collect();
            items.sort_by(|a, b| b.downloads.cmp(&a.downloads).then_with(|| a.id.cmp(&b.id)));
            Ok(items)
        })
    }

    fn get_package<'a>(&'a self, id: &'a str) -> StoreFuture<'a, PackageDetail> {
        Box::pin(async move {
            let guard = self.packages.read().await;
            guard
                .get(id)
                .map(|p| p.detail.clone())
                .ok_or_else(|| MarketplaceError::NotFound(format!("Package '{id}'")))
        })
    }

    fn download_version<'a>(
        &'a self,
        id: &'a str,
        version: &'a str,
    ) -> StoreFuture<'a, DownloadResponse> {
        Box::pin(async move {
            let mut guard = self.packages.write().await;
            let pkg = guard
                .get_mut(id)
                .ok_or_else(|| MarketplaceError::NotFound(format!("Package '{id}'")))?;
            let ver = pkg
                .detail
                .versions
                .iter()
                .find(|v| v.version == version)
                .cloned()
                .ok_or_else(|| {
                    MarketplaceError::NotFound(format!("Package '{id}' version '{version}'"))
                })?;

            pkg.detail.summary.downloads += 1;
            Ok(DownloadResponse {
                package_id: id.to_string(),
                version: ver.version,
                sha256: ver.sha256,
                ed25519_signature: ver.ed25519_signature,
                public_key_id: ver.public_key_id,
                trust_status: pkg.detail.summary.trust_status,
                downloads: pkg.detail.summary.downloads,
                artifact_payload: ver.artifact_payload,
            })
        })
    }

    fn rate_package<'a>(
        &'a self,
        id: &'a str,
        rating: RatingInput,
    ) -> StoreFuture<'a, PackageSummary> {
        Box::pin(async move {
            if !(1..=5).contains(&rating.score) {
                return Err(MarketplaceError::Validation(
                    "Rating score must be between 1 and 5".to_string(),
                ));
            }
            if rating.author.trim().is_empty() {
                return Err(MarketplaceError::Validation(
                    "Rating author must not be empty".to_string(),
                ));
            }

            let mut guard = self.packages.write().await;
            let pkg = guard
                .get_mut(id)
                .ok_or_else(|| MarketplaceError::NotFound(format!("Package '{id}'")))?;

            pkg.ratings.push(rating);
            let count = pkg.ratings.len() as u64;
            let sum: u64 = pkg.ratings.iter().map(|r| u64::from(r.score)).sum();
            pkg.detail.summary.rating_count = count;
            pkg.detail.summary.average_rating = (sum as f64) / (count as f64);

            Ok(pkg.detail.summary.clone())
        })
    }

    fn publish_package(
        &self,
        req: PublishRequest,
        trust_status: PackageTrustStatus,
    ) -> StoreFuture<'_, PackageDetail> {
        Box::pin(async move {
            let mut guard = self.packages.write().await;
            let id = req.manifest.id.clone();
            let now = Utc::now().to_rfc3339();
            let new_version = PackageVersion {
                version: req.manifest.version.clone(),
                sha256: req.sha256,
                ed25519_signature: req.ed25519_signature,
                public_key_id: req.public_key_id,
                artifact_payload: req.artifact_payload,
                published_at: now,
            };

            if let Some(existing) = guard.get_mut(&id) {
                if existing
                    .detail
                    .versions
                    .iter()
                    .any(|v| v.version == new_version.version)
                {
                    return Err(MarketplaceError::Conflict(format!(
                        "Version '{}' already exists for package '{id}'",
                        new_version.version
                    )));
                }
                existing.detail.summary.latest_version = new_version.version.clone();
                existing.detail.summary.name = req.manifest.name;
                existing.detail.summary.description = req.manifest.description;
                existing.detail.summary.trust_status = trust_status;
                existing.detail.permissions = req.manifest.permissions;
                existing.detail.versions.push(new_version);
                return Ok(existing.detail.clone());
            }

            let detail = PackageDetail {
                summary: PackageSummary {
                    id: id.clone(),
                    name: req.manifest.name,
                    author: req.manifest.author,
                    description: req.manifest.description,
                    kind: req.manifest.kind,
                    latest_version: new_version.version.clone(),
                    trust_status,
                    downloads: 0,
                    average_rating: 0.0,
                    rating_count: 0,
                },
                versions: vec![new_version],
                permissions: req.manifest.permissions,
            };
            guard.insert(
                id,
                StoredPackage {
                    detail: detail.clone(),
                    ratings: Vec::new(),
                },
            );
            Ok(detail)
        })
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
            store: Arc::new(InMemoryPackageStore::with_tier1_defaults()),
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
) -> Result<Json<Vec<PackageSummary>>, MarketplaceError> {
    let items = state.store.list_packages().await?;
    Ok(Json(items))
}

async fn search_packages_handler(
    State(state): State<AppState>,
    Query(params): Query<SearchParams>,
) -> Result<Json<Vec<PackageSummary>>, MarketplaceError> {
    let q = params.q.unwrap_or_default();
    let items = state.store.search_packages(&q, params.kind).await?;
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
) -> Result<Json<DownloadResponse>, MarketplaceError> {
    let payload = state.store.download_version(&id, &ver).await?;
    Ok(Json(payload))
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
    validate_package_manifest(&req.manifest)?;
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
    use tokio::net::TcpListener;

    fn sample_valid_theme_manifest() -> NvPkgManifest {
        NvPkgManifest {
            id: "obsidian-neon".to_string(),
            name: "Obsidian Neon".to_string(),
            version: "1.2.0".to_string(),
            author: "damian".to_string(),
            description: "High contrast dark theme".to_string(),
            kind: PackageKind::Theme,
            entry_paths: vec!["themes/obsidian-neon.nvtheme".to_string()],
            permissions: vec!["theme:apply".to_string()],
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

    #[test]
    fn test_manifest_validation_rejects_traversal_absolute_semver_and_unsafe_css() {
        let valid = sample_valid_theme_manifest();
        assert!(validate_package_manifest(&valid).is_ok());

        let mut bad_traversal = valid.clone();
        bad_traversal.entry_paths = vec!["../../etc/passwd".to_string()];
        assert!(matches!(
            validate_package_manifest(&bad_traversal),
            Err(MarketplaceError::SecurityViolation(_))
        ));

        let mut bad_abs = valid.clone();
        bad_abs.entry_paths = vec!["C:\\Windows\\System32\\cmd.exe".to_string()];
        assert!(matches!(
            validate_package_manifest(&bad_abs),
            Err(MarketplaceError::SecurityViolation(_))
        ));

        let mut bad_unix_abs = valid.clone();
        bad_unix_abs.entry_paths = vec!["/usr/local/bin/evil".to_string()];
        assert!(matches!(
            validate_package_manifest(&bad_unix_abs),
            Err(MarketplaceError::SecurityViolation(_))
        ));

        let mut bad_semver = valid.clone();
        bad_semver.version = "v1.0".to_string();
        assert!(matches!(
            validate_package_manifest(&bad_semver),
            Err(MarketplaceError::Validation(_))
        ));

        let mut bad_id = valid.clone();
        bad_id.id = "../evil".to_string();
        assert!(matches!(
            validate_package_manifest(&bad_id),
            Err(MarketplaceError::Validation(_))
        ));

        let mut bad_css = valid;
        bad_css.nvtheme = Some(serde_json::json!({
            "schema_version": 1,
            "id": "obsidian-neon",
            "name": "Evil Theme",
            "variant": "dark",
            "ui_tokens": {
                "--bg-primary": "url(https://evil.example/leak.png)"
            }
        }));
        assert!(matches!(
            validate_package_manifest(&bad_css),
            Err(MarketplaceError::SecurityViolation(_))
        ));
    }

    #[test]
    fn test_signature_verifier_rejects_malformed_and_distinguishes_verified() {
        let verifier = DefaultSignatureVerifier;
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

        let community_ok = SignatureMetadata {
            public_key_id: "community-key-42",
            ..verified_ok
        };
        assert_eq!(
            verifier.verify(&community_ok).unwrap(),
            PackageTrustStatus::Community
        );
    }

    #[tokio::test]
    async fn test_marketplace_router_end_to_end() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let router = create_router(AppState::in_memory());

        let server_handle = tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });

        let base = format!("http://{addr}");
        let client = reqwest::Client::new();

        // 1. Health check
        let health = client.get(format!("{base}/health")).send().await.unwrap();
        assert_eq!(health.status(), reqwest::StatusCode::OK);

        // 2. List seeded Tier-1 packages
        let list: Vec<PackageSummary> = client
            .get(format!("{base}/v1/packages"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(list.iter().any(|p| p.id == "noven.pack.godot-csharp"));

        // 3. Publish a valid community theme package
        let publish_req = PublishRequest {
            manifest: sample_valid_theme_manifest(),
            sha256: "0".repeat(64),
            ed25519_signature: "1".repeat(128),
            public_key_id: "community-author-1".to_string(),
            artifact_payload: "{\"theme\":true}".to_string(),
        };
        let pub_resp = client
            .post(format!("{base}/v1/publish"))
            .json(&publish_req)
            .send()
            .await
            .unwrap();
        assert_eq!(pub_resp.status(), reqwest::StatusCode::CREATED);
        let published: PackageDetail = pub_resp.json().await.unwrap();
        assert_eq!(published.summary.trust_status, PackageTrustStatus::Community);

        // 4. Search by query
        let found: Vec<PackageSummary> = client
            .get(format!("{base}/v1/search?q=obsidian"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].id, "obsidian-neon");

        // 5. Get package detail & download version (increments download count)
        let dl: DownloadResponse = client
            .get(format!("{base}/v1/packages/obsidian-neon/versions/1.2.0/download"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(dl.downloads, 1);

        // 6. Rate package
        let rated: PackageSummary = client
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
        assert_eq!(rated.rating_count, 1);
        assert!((rated.average_rating - 4.0).abs() < f64::EPSILON);

        server_handle.abort();
    }
}
