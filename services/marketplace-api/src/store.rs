use crate::models::{
    DownloadResponse, PackageDetail, PackageKind, PackageSummary, PackageTrustStatus,
    PackageVersion, PublishRequest, RatingInput,
};
use crate::MarketplaceError;
use chrono::Utc;
use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tokio::sync::RwLock;

pub type StoreFuture<'a, T> = Pin<Box<dyn Future<Output = Result<T, MarketplaceError>> + Send + 'a>>;

#[derive(Debug, Clone)]
pub enum DownloadOutcome {
    Content {
        response: DownloadResponse,
        etag: String,
    },
    NotModified {
        etag: String,
    },
}

pub fn compute_etag(package_id: &str, version: &str, sha256: &str) -> String {
    format!("\"{package_id}-{version}-{}\"", sha256.to_ascii_lowercase())
}

pub fn if_none_match_matches(header_value: &str, etag: &str) -> bool {
    let target = etag.trim().strip_prefix("W/").unwrap_or(etag.trim());
    header_value.split(',').any(|candidate| {
        let trimmed = candidate.trim();
        if trimmed == "*" {
            return true;
        }
        let normalized = trimmed.strip_prefix("W/").unwrap_or(trimmed);
        normalized == target
    })
}

pub trait PackageStore: Send + Sync {
    fn list_packages(
        &self,
        kind: Option<PackageKind>,
        verified: Option<bool>,
    ) -> StoreFuture<'_, Vec<PackageSummary>>;
    fn search_packages<'a>(
        &'a self,
        query: &'a str,
        kind: Option<PackageKind>,
        verified: Option<bool>,
    ) -> StoreFuture<'a, Vec<PackageSummary>>;
    fn get_package<'a>(&'a self, id: &'a str) -> StoreFuture<'a, PackageDetail>;
    fn download_version<'a>(
        &'a self,
        id: &'a str,
        version: &'a str,
        if_none_match: Option<&'a str>,
    ) -> StoreFuture<'a, DownloadOutcome>;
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
    downloads: Arc<AtomicU64>,
    ratings: Vec<RatingInput>,
}

impl StoredPackage {
    fn summary_snapshot(&self) -> PackageSummary {
        let mut summary = self.detail.summary.clone();
        summary.downloads = self.downloads.load(Ordering::Acquire);
        summary
    }

    fn detail_snapshot(&self) -> PackageDetail {
        let mut detail = self.detail.clone();
        detail.summary.downloads = self.downloads.load(Ordering::Acquire);
        detail
    }
}

fn matches_filters(
    summary: &PackageSummary,
    kind: Option<PackageKind>,
    verified: Option<bool>,
) -> bool {
    if let Some(expected_kind) = kind {
        if summary.kind != expected_kind {
            return false;
        }
    }
    if let Some(expected_verified) = verified {
        let is_verified = summary.trust_status == PackageTrustStatus::Verified;
        if is_verified != expected_verified {
            return false;
        }
    }
    true
}

#[derive(Default, Clone)]
pub struct MarketplaceStore {
    packages: Arc<RwLock<HashMap<String, StoredPackage>>>,
}

pub type InMemoryPackageStore = MarketplaceStore;

impl MarketplaceStore {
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
                vec!["godot", "gdscript", "csharp", "dotnet", "lsp", "dap"],
                PackageKind::LanguagePack,
                vec![
                    "lsp:tcp:127.0.0.1:6005".to_string(),
                    "dap:tcp:127.0.0.1:6006".to_string(),
                ],
            ),
            (
                "noven.pack.cpp-cmake",
                "C/C++ & CMake Pack",
                "Noven Team",
                "clangd, lldb-dap, and compile_commands.json generator",
                vec!["cpp", "c", "cmake", "clangd", "lldb", "lsp", "dap"],
                PackageKind::LanguagePack,
                vec![
                    "lsp:stdio:clangd".to_string(),
                    "dap:stdio:lldb-dap".to_string(),
                ],
            ),
            (
                "noven.pack.go-devops",
                "Go & DevOps Pack",
                "Noven Team",
                "gopls, dlv dap, YAML SchemaStore, and SQLite RO inspector",
                vec!["go", "golang", "devops", "yaml", "sqlite", "lsp", "dap"],
                PackageKind::LanguagePack,
                vec!["lsp:stdio:gopls".to_string(), "dap:stdio:dlv".to_string()],
            ),
        ];

        for (id, name, author, desc, tags, kind, perms) in seed {
            let summary = PackageSummary {
                id: id.to_string(),
                name: name.to_string(),
                author: author.to_string(),
                description: desc.to_string(),
                tags: tags.into_iter().map(str::to_string).collect(),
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
                    downloads: Arc::new(AtomicU64::new(0)),
                    ratings: vec![RatingInput {
                        score: 5,
                        review: Some("Official Tier-1 Pack".to_string()),
                        author: "noven-team".to_string(),
                    }],
                },
            );
        }

        Self {
            packages: Arc::new(RwLock::new(map)),
        }
    }
}

impl PackageStore for MarketplaceStore {
    fn list_packages(
        &self,
        kind: Option<PackageKind>,
        verified: Option<bool>,
    ) -> StoreFuture<'_, Vec<PackageSummary>> {
        Box::pin(async move {
            let guard = self.packages.read().await;
            let mut items: Vec<PackageSummary> = guard
                .values()
                .filter(|p| matches_filters(&p.detail.summary, kind, verified))
                .map(StoredPackage::summary_snapshot)
                .collect();
            items.sort_by(|a, b| a.id.cmp(&b.id));
            Ok(items)
        })
    }

    fn search_packages<'a>(
        &'a self,
        query: &'a str,
        kind: Option<PackageKind>,
        verified: Option<bool>,
    ) -> StoreFuture<'a, Vec<PackageSummary>> {
        Box::pin(async move {
            let needle = query.trim().to_ascii_lowercase();
            let guard = self.packages.read().await;
            let mut items: Vec<PackageSummary> = guard
                .values()
                .filter(|p| matches_filters(&p.detail.summary, kind, verified))
                .filter(|p| {
                    let s = &p.detail.summary;
                    needle.is_empty()
                        || s.id.to_ascii_lowercase().contains(&needle)
                        || s.name.to_ascii_lowercase().contains(&needle)
                        || s.description.to_ascii_lowercase().contains(&needle)
                        || s.author.to_ascii_lowercase().contains(&needle)
                        || s.tags
                            .iter()
                            .any(|t| t.to_ascii_lowercase().contains(&needle))
                })
                .map(StoredPackage::summary_snapshot)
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
                .map(StoredPackage::detail_snapshot)
                .ok_or_else(|| MarketplaceError::NotFound(format!("Package '{id}'")))
        })
    }

    fn download_version<'a>(
        &'a self,
        id: &'a str,
        version: &'a str,
        if_none_match: Option<&'a str>,
    ) -> StoreFuture<'a, DownloadOutcome> {
        Box::pin(async move {
            // Read lock suffices because download counter uses AtomicU64.
            let guard = self.packages.read().await;
            let pkg = guard
                .get(id)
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

            let etag = compute_etag(id, &ver.version, &ver.sha256);
            if let Some(inm) = if_none_match {
                if if_none_match_matches(inm, &etag) {
                    return Ok(DownloadOutcome::NotModified { etag });
                }
            }

            let downloads = pkg.downloads.fetch_add(1, Ordering::SeqCst) + 1;
            Ok(DownloadOutcome::Content {
                etag,
                response: DownloadResponse {
                    package_id: id.to_string(),
                    version: ver.version,
                    sha256: ver.sha256,
                    ed25519_signature: ver.ed25519_signature,
                    public_key_id: ver.public_key_id,
                    trust_status: pkg.detail.summary.trust_status,
                    downloads,
                    artifact_payload: ver.artifact_payload,
                },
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

            Ok(pkg.summary_snapshot())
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
                existing.detail.summary.tags = req.manifest.tags;
                existing.detail.summary.trust_status = trust_status;
                existing.detail.permissions = req.manifest.permissions;
                existing.detail.versions.push(new_version);
                return Ok(existing.detail_snapshot());
            }

            let detail = PackageDetail {
                summary: PackageSummary {
                    id: id.clone(),
                    name: req.manifest.name,
                    author: req.manifest.author,
                    description: req.manifest.description,
                    tags: req.manifest.tags,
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
                    downloads: Arc::new(AtomicU64::new(0)),
                    ratings: Vec::new(),
                },
            );
            Ok(detail)
        })
    }
}
