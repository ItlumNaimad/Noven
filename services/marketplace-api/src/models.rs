use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PackageTrustStatus {
    Verified,
    Community,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PackageKind {
    Theme,
    LanguagePack,
    Extension,
    SnippetPack,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NvPkgManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub kind: PackageKind,
    #[serde(default)]
    pub entry_paths: Vec<String>,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub wasm_permissions: Vec<String>,
    #[serde(default)]
    pub nvtheme: Option<serde_json::Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PackageVersion {
    pub version: String,
    pub sha256: String,
    pub ed25519_signature: String,
    pub public_key_id: String,
    pub artifact_payload: String,
    pub published_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PackageSummary {
    pub id: String,
    pub name: String,
    pub author: String,
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub kind: PackageKind,
    pub latest_version: String,
    pub trust_status: PackageTrustStatus,
    pub downloads: u64,
    pub average_rating: f64,
    pub rating_count: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PackageDetail {
    pub summary: PackageSummary,
    pub versions: Vec<PackageVersion>,
    pub permissions: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RatingInput {
    pub score: u8,
    #[serde(default)]
    pub review: Option<String>,
    pub author: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PublishRequest {
    pub manifest: NvPkgManifest,
    pub sha256: String,
    pub ed25519_signature: String,
    pub public_key_id: String,
    pub artifact_payload: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DownloadResponse {
    pub package_id: String,
    pub version: String,
    pub sha256: String,
    pub ed25519_signature: String,
    pub public_key_id: String,
    pub trust_status: PackageTrustStatus,
    pub downloads: u64,
    pub artifact_payload: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ListParams {
    #[serde(default)]
    pub kind: Option<PackageKind>,
    #[serde(default)]
    pub verified: Option<bool>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct SearchParams {
    #[serde(default)]
    pub q: Option<String>,
    #[serde(default)]
    pub kind: Option<PackageKind>,
    #[serde(default)]
    pub verified: Option<bool>,
}
