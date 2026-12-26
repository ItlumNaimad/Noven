use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufReader, Cursor, Read, Write};
use std::path::{Component, Path};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub const NVPHOTO_FORMAT_VERSION: u32 = 1;
const MANIFEST_ENTRY: &str = "manifest.json";
const PREVIEW_ENTRY: &str = "preview.png";
const LAYERS_PREFIX: &str = "layers/";
const MAX_LAYER_ID_LEN: usize = 128;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NvPhotoLayerMeta {
    pub id: String,
    pub name: String,
    pub visible: bool,
    pub locked: bool,
    pub opacity: f64,
    pub blend_mode: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NvPhotoManifest {
    pub version: u32,
    pub id: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    pub layers: Vec<NvPhotoLayerMeta>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NvPhotoLoaded {
    pub manifest: NvPhotoManifest,
    pub layer_pngs: HashMap<String, String>,
}

/// Validates a layer identifier to prevent path traversal and invalid archive entry names.
pub fn validate_layer_id(id: &str) -> Result<(), String> {
    if id.is_empty() {
        return Err("Layer ID must not be empty".to_string());
    }
    if id.len() > MAX_LAYER_ID_LEN {
        return Err(format!(
            "Layer ID exceeds maximum length of {MAX_LAYER_ID_LEN} characters"
        ));
    }
    if id.contains('/') || id.contains('\\') || id.contains("..") {
        return Err(format!(
            "Layer ID '{id}' contains forbidden path characters"
        ));
    }
    if !id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(format!(
            "Layer ID '{id}' must contain only ASCII alphanumeric characters, '-', or '_'"
        ));
    }
    Ok(())
}

fn validate_archive_entry_name(name: &str) -> Result<(), String> {
    if name.is_empty() {
        return Err("Archive contains an empty entry name".to_string());
    }
    if name.contains('\0') || name.contains('\\') || name.contains(':') {
        return Err(format!(
            "Archive entry '{name}' contains forbidden characters"
        ));
    }
    if name.starts_with('/') {
        return Err(format!(
            "Archive entry '{name}' must not be an absolute path"
        ));
    }
    for segment in name.split('/') {
        if segment == ".." || segment == "." {
            return Err(format!(
                "Archive entry '{name}' contains path traversal segment"
            ));
        }
    }
    let normalized = name.trim_end_matches('/');
    if !normalized.is_empty() {
        for component in Path::new(normalized).components() {
            if !matches!(component, Component::Normal(_)) {
                return Err(format!(
                    "Archive entry '{name}' is not a safe relative path"
                ));
            }
        }
    }
    Ok(())
}

fn decode_base64_png(input: &str, label: &str) -> Result<Vec<u8>, String> {
    let trimmed = input.trim();
    let payload = if let Some(rest) = trimmed.strip_prefix("data:") {
        let (_, encoded) = rest
            .split_once(";base64,")
            .ok_or_else(|| format!("Invalid data URL format for {label}"))?;
        encoded
    } else {
        trimmed
    };
    STANDARD
        .decode(payload)
        .map_err(|e| format!("Invalid base64 PNG data for {label}: {e}"))
}

/// Saves a `.nvphoto` ZIP (deflate) archive containing `manifest.json`, `layers/<id>.png`,
/// and an optional `preview.png`. Returns the archive size in bytes.
pub fn save_nvphoto_archive(
    path: &Path,
    manifest: &NvPhotoManifest,
    layer_pngs: &HashMap<String, Vec<u8>>,
    preview_png: Option<&[u8]>,
) -> Result<u64, String> {
    if manifest.version != NVPHOTO_FORMAT_VERSION {
        return Err(format!(
            "Unsupported .nvphoto manifest version: expected {NVPHOTO_FORMAT_VERSION}, got {}",
            manifest.version
        ));
    }

    for layer in &manifest.layers {
        validate_layer_id(&layer.id)?;
    }

    let mut sorted_ids: Vec<&String> = layer_pngs.keys().collect();
    for id in &sorted_ids {
        validate_layer_id(id)?;
    }
    sorted_ids.sort();

    let manifest_bytes = serde_json::to_vec_pretty(manifest)
        .map_err(|e| format!("Failed to serialize .nvphoto manifest: {e}"))?;

    let mut cursor = Cursor::new(Vec::new());
    {
        let mut writer = ZipWriter::new(&mut cursor);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        writer
            .start_file(MANIFEST_ENTRY, options)
            .map_err(|e| format!("Failed to create manifest entry: {e}"))?;
        writer
            .write_all(&manifest_bytes)
            .map_err(|e| format!("Failed to write manifest entry: {e}"))?;

        for id in sorted_ids {
            let entry_name = format!("{LAYERS_PREFIX}{id}.png");
            let png_bytes = &layer_pngs[id];
            writer
                .start_file(entry_name, options)
                .map_err(|e| format!("Failed to create layer entry '{id}': {e}"))?;
            writer
                .write_all(png_bytes)
                .map_err(|e| format!("Failed to write layer entry '{id}': {e}"))?;
        }

        if let Some(preview) = preview_png {
            writer
                .start_file(PREVIEW_ENTRY, options)
                .map_err(|e| format!("Failed to create preview entry: {e}"))?;
            writer
                .write_all(preview)
                .map_err(|e| format!("Failed to write preview entry: {e}"))?;
        }

        writer
            .finish()
            .map_err(|e| format!("Failed to finalize .nvphoto archive: {e}"))?;
    }

    let bytes = cursor.into_inner();
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create parent directory: {e}"))?;
    }
    fs::write(path, &bytes)
        .map_err(|e| format!("Failed to write .nvphoto file '{}': {e}", path.display()))?;

    Ok(bytes.len() as u64)
}

/// Loads and validates a `.nvphoto` ZIP archive, returning its manifest and base64 PNG layers.
pub fn load_nvphoto_archive(path: &Path) -> Result<NvPhotoLoaded, String> {
    let file = File::open(path)
        .map_err(|e| format!("Failed to open .nvphoto file '{}': {e}", path.display()))?;
    let mut archive = ZipArchive::new(BufReader::new(file))
        .map_err(|e| format!("Failed to read .nvphoto archive '{}': {e}", path.display()))?;

    // Validate all entry paths up front to reject zip-slip archives even on unused entries.
    let mut entry_names = Vec::with_capacity(archive.len());
    for idx in 0..archive.len() {
        let entry = archive
            .by_index(idx)
            .map_err(|e| format!("Failed to inspect archive entry {idx}: {e}"))?;
        let name = entry.name().to_string();
        validate_archive_entry_name(&name)?;
        entry_names.push(name);
    }

    let manifest_bytes = {
        let mut entry = archive
            .by_name(MANIFEST_ENTRY)
            .map_err(|_| "Archive is missing required 'manifest.json'".to_string())?;
        let mut buf = Vec::new();
        entry
            .read_to_end(&mut buf)
            .map_err(|e| format!("Failed to read manifest.json: {e}"))?;
        buf
    };

    let manifest: NvPhotoManifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| format!("Failed to parse manifest.json: {e}"))?;

    if manifest.version != NVPHOTO_FORMAT_VERSION {
        return Err(format!(
            "Unsupported .nvphoto manifest version: expected {NVPHOTO_FORMAT_VERSION}, got {}",
            manifest.version
        ));
    }

    for layer in &manifest.layers {
        validate_layer_id(&layer.id)?;
    }

    let mut layer_pngs = HashMap::new();
    for name in entry_names {
        if let Some(id) = name
            .strip_prefix(LAYERS_PREFIX)
            .and_then(|rest| rest.strip_suffix(".png"))
        {
            validate_layer_id(id)?;
            let mut entry = archive
                .by_name(&name)
                .map_err(|e| format!("Failed to open layer entry '{name}': {e}"))?;
            let mut png_bytes = Vec::new();
            entry
                .read_to_end(&mut png_bytes)
                .map_err(|e| format!("Failed to read layer entry '{name}': {e}"))?;
            layer_pngs.insert(id.to_string(), STANDARD.encode(&png_bytes));
        }
    }

    Ok(NvPhotoLoaded {
        manifest,
        layer_pngs,
    })
}

/// Saves a `.nvphoto` project archive from base64-encoded PNG layer payloads.
#[tauri::command]
pub fn save_nvphoto(
    path: String,
    manifest: NvPhotoManifest,
    layer_pngs_base64: HashMap<String, String>,
    preview_png_base64: Option<String>,
) -> Result<u64, String> {
    let mut layer_pngs = HashMap::with_capacity(layer_pngs_base64.len());
    for (id, b64) in layer_pngs_base64 {
        validate_layer_id(&id)?;
        let bytes = decode_base64_png(&b64, &format!("layer '{id}'"))?;
        layer_pngs.insert(id, bytes);
    }

    let preview_bytes = match preview_png_base64 {
        Some(ref b64) => Some(decode_base64_png(b64, "preview")?),
        None => None,
    };

    save_nvphoto_archive(
        Path::new(&path),
        &manifest,
        &layer_pngs,
        preview_bytes.as_deref(),
    )
}

/// Loads a `.nvphoto` project archive from disk.
#[tauri::command]
pub fn load_nvphoto(path: String) -> Result<NvPhotoLoaded, String> {
    load_nvphoto_archive(Path::new(&path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use uuid::Uuid;

    fn temp_nvphoto() -> PathBuf {
        std::env::temp_dir().join(format!("noven_photo_archive_{}.nvphoto", Uuid::new_v4()))
    }

    fn sample_manifest() -> NvPhotoManifest {
        NvPhotoManifest {
            version: 1,
            id: "doc-1".to_string(),
            name: "Icon Studio".to_string(),
            width: 64,
            height: 64,
            project_id: Some("proj-42".to_string()),
            layers: vec![NvPhotoLayerMeta {
                id: "layer_bg-1".to_string(),
                name: "Background".to_string(),
                visible: true,
                locked: false,
                opacity: 1.0,
                blend_mode: "normal".to_string(),
                x: -4,
                y: 8,
                width: 64,
                height: 64,
            }],
            created_at: "2026-12-26T18:00:00Z".to_string(),
            updated_at: "2026-12-26T18:30:00Z".to_string(),
        }
    }

    #[test]
    fn test_validate_layer_id() {
        assert!(validate_layer_id("layer_1-abc").is_ok());
        assert!(validate_layer_id("01234567-89ab-cdef-0123-456789abcdef").is_ok());

        for bad in [
            "",
            "..",
            "../evil",
            "a/b",
            "a\\b",
            "layer.png",
            "layer name",
            "id:win",
        ] {
            assert!(
                validate_layer_id(bad).is_err(),
                "expected error for '{bad}'"
            );
        }
    }

    #[test]
    fn test_nvphoto_save_load_roundtrip() {
        let path = temp_nvphoto();
        let manifest = sample_manifest();
        let png_bytes = b"\x89PNG\r\n\x1a\nfake-layer-bytes".to_vec();
        let preview_bytes = b"\x89PNG\r\n\x1a\nfake-preview".to_vec();

        let mut layers = HashMap::new();
        layers.insert("layer_bg-1".to_string(), png_bytes.clone());

        let written =
            save_nvphoto_archive(&path, &manifest, &layers, Some(&preview_bytes)).unwrap();
        assert!(written > 0);

        let loaded = load_nvphoto_archive(&path).unwrap();
        assert_eq!(loaded.manifest, manifest);
        assert_eq!(
            loaded.layer_pngs.get("layer_bg-1"),
            Some(&STANDARD.encode(&png_bytes))
        );

        // Verify camelCase serde shape matches src/types/photo.ts
        let json = serde_json::to_value(&loaded.manifest).unwrap();
        assert_eq!(json["projectId"], "proj-42");
        assert_eq!(json["layers"][0]["blendMode"], "normal");
        assert_eq!(json["createdAt"], "2026-12-26T18:00:00Z");

        // Verify preview.png was stored
        let file = File::open(&path).unwrap();
        let mut archive = ZipArchive::new(BufReader::new(file)).unwrap();
        assert!(archive.by_name(PREVIEW_ENTRY).is_ok());

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn test_nvphoto_rejects_zip_slip_and_bad_version() {
        let path = temp_nvphoto();
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        {
            let file = File::create(&path).unwrap();
            let mut writer = ZipWriter::new(file);
            writer.start_file(MANIFEST_ENTRY, options).unwrap();
            writer
                .write_all(&serde_json::to_vec(&sample_manifest()).unwrap())
                .unwrap();
            writer.start_file("layers/../../evil.png", options).unwrap();
            writer.write_all(b"evil").unwrap();
            writer.finish().unwrap();
        }
        let err = load_nvphoto_archive(&path).unwrap_err();
        assert!(err.contains("traversal") || err.contains("forbidden") || err.contains("safe"));

        // Unsupported manifest version
        let mut bad_manifest = sample_manifest();
        bad_manifest.version = 99;
        let save_err =
            save_nvphoto_archive(&path, &bad_manifest, &HashMap::new(), None).unwrap_err();
        assert!(save_err.contains("version"));

        {
            let file = File::create(&path).unwrap();
            let mut writer = ZipWriter::new(file);
            writer.start_file(MANIFEST_ENTRY, options).unwrap();
            writer
                .write_all(&serde_json::to_vec(&bad_manifest).unwrap())
                .unwrap();
            writer.finish().unwrap();
        }
        let load_err = load_nvphoto_archive(&path).unwrap_err();
        assert!(load_err.contains("version"));

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn test_save_load_commands_accept_data_url() {
        let path = temp_nvphoto();
        let path_str = path.to_string_lossy().to_string();
        let manifest = sample_manifest();
        let raw_png = b"\x89PNG\r\n\x1a\ncmd-bytes".to_vec();
        let data_url = format!("data:image/png;base64,{}", STANDARD.encode(&raw_png));

        let mut layers = HashMap::new();
        layers.insert("layer_bg-1".to_string(), data_url);

        let written = save_nvphoto(path_str.clone(), manifest.clone(), layers, None).unwrap();
        assert!(written > 0);

        let loaded = load_nvphoto(path_str).unwrap();
        assert_eq!(loaded.manifest, manifest);
        assert_eq!(
            loaded.layer_pngs.get("layer_bg-1"),
            Some(&STANDARD.encode(&raw_png))
        );

        let _ = fs::remove_file(&path);
    }
}
