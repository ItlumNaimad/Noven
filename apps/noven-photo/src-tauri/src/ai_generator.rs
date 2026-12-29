use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::{ImageFormat, ImageReader};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::Cursor;
use std::path::Path;
use std::time::{Duration, Instant};
use tokio::process::Command;
use uuid::Uuid;

pub const DEFAULT_COMFYUI_ENDPOINT: &str = "http://127.0.0.1:8188";
pub const DEFAULT_A1111_ENDPOINT: &str = "http://127.0.0.1:7860";
pub const DEFAULT_SDCPP_ENDPOINT: &str = "http://127.0.0.1:8080";

const DETECT_TIMEOUT_MS: u64 = 1_500;
const DEFAULT_GENERATE_TIMEOUT_SECS: u64 = 120;
const MIN_TIMEOUT_SECS: u64 = 5;
const MAX_TIMEOUT_SECS: u64 = 600;
const COMFY_POLL_INTERVAL_MS: u64 = 250;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AiProviderKind {
    Comfyui,
    A1111,
    Sdcpp,
}

impl AiProviderKind {
    pub fn default_endpoint(self) -> &'static str {
        match self {
            AiProviderKind::Comfyui => DEFAULT_COMFYUI_ENDPOINT,
            AiProviderKind::A1111 => DEFAULT_A1111_ENDPOINT,
            AiProviderKind::Sdcpp => DEFAULT_SDCPP_ENDPOINT,
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            AiProviderKind::Comfyui => "ComfyUI",
            AiProviderKind::A1111 => "A1111 / Forge",
            AiProviderKind::Sdcpp => "SD.cpp",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderHealth {
    pub provider: AiProviderKind,
    pub endpoint_url: String,
    pub reachable: bool,
    pub models: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiGenerateRequest {
    pub provider: AiProviderKind,
    #[serde(default, alias = "endpoint_url")]
    pub endpoint_url: Option<String>,
    #[serde(default, alias = "cli_binary_path")]
    pub cli_binary_path: Option<String>,
    #[serde(default, alias = "model_path")]
    pub model_path: Option<String>,
    pub prompt: String,
    #[serde(default, alias = "negative_prompt")]
    pub negative_prompt: Option<String>,
    #[serde(default = "default_dimension")]
    pub width: u32,
    #[serde(default = "default_dimension")]
    pub height: u32,
    #[serde(default = "default_steps")]
    pub steps: u32,
    #[serde(default = "default_cfg_scale", alias = "cfg_scale")]
    pub cfg_scale: f32,
    #[serde(default = "default_seed")]
    pub seed: i64,
    #[serde(default)]
    pub checkpoint: Option<String>,
    #[serde(default)]
    pub sampler: Option<String>,
    #[serde(default, alias = "timeout_secs")]
    pub timeout_secs: Option<u64>,
}

fn default_dimension() -> u32 {
    512
}

fn default_steps() -> u32 {
    20
}

fn default_cfg_scale() -> f32 {
    7.0
}

fn default_seed() -> i64 {
    -1
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiGenerateResult {
    pub png_base64: String,
    pub data_url: String,
    pub width: u32,
    pub height: u32,
    pub seed: i64,
    pub provider: AiProviderKind,
    pub model: String,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone)]
struct NormalizedParams {
    prompt: String,
    negative_prompt: String,
    width: u32,
    height: u32,
    steps: u32,
    cfg_scale: f32,
    seed: i64,
    timeout: Duration,
}

fn clamp_and_round_dim(dim: u32) -> u32 {
    let clamped = dim.clamp(64, 2048);
    ((clamped + 4) / 8 * 8).clamp(64, 2048)
}

pub fn validate_endpoint_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Endpoint URL cannot be empty".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return Err(format!(
            "Invalid endpoint URL '{trimmed}': only http:// and https:// schemes are allowed"
        ));
    }
    let rest = if lower.starts_with("http://") {
        &trimmed[7..]
    } else {
        &trimmed[8..]
    };
    if rest.is_empty() || rest.starts_with('/') {
        return Err(format!("Invalid endpoint URL '{trimmed}': missing host"));
    }
    Ok(trimmed.to_string())
}

fn resolve_endpoint(provider: AiProviderKind, override_url: Option<&str>) -> Result<String, String> {
    match override_url {
        Some(raw) if !raw.trim().is_empty() => validate_endpoint_url(raw),
        Some(_) => Err("Endpoint URL cannot be empty".to_string()),
        None => Ok(provider.default_endpoint().to_string()),
    }
}

fn normalize_params(req: &AiGenerateRequest) -> Result<NormalizedParams, String> {
    let prompt = req.prompt.trim().to_string();
    if prompt.is_empty() {
        return Err("Prompt cannot be empty".to_string());
    }
    let negative_prompt = req.negative_prompt.clone().unwrap_or_default().trim().to_string();
    let width = clamp_and_round_dim(req.width);
    let height = clamp_and_round_dim(req.height);
    let steps = req.steps.clamp(1, 100);
    let cfg_scale = if req.cfg_scale.is_finite() {
        req.cfg_scale.clamp(1.0, 30.0)
    } else {
        default_cfg_scale()
    };
    let timeout_secs = req
        .timeout_secs
        .unwrap_or(DEFAULT_GENERATE_TIMEOUT_SECS)
        .clamp(MIN_TIMEOUT_SECS, MAX_TIMEOUT_SECS);

    Ok(NormalizedParams {
        prompt,
        negative_prompt,
        width,
        height,
        steps,
        cfg_scale,
        seed: req.seed,
        timeout: Duration::from_secs(timeout_secs),
    })
}

fn build_http_client(timeout: Duration) -> Result<Client, String> {
    Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))
}

fn strip_data_url_prefix(b64: &str) -> &str {
    let trimmed = b64.trim();
    if let Some(idx) = trimmed.find("base64,") {
        &trimmed[idx + 7..]
    } else {
        trimmed
    }
}

fn validate_and_reencode_png(bytes: &[u8]) -> Result<(Vec<u8>, u32, u32), String> {
    let img = image::load_from_memory(bytes)
        .map_err(|e| format!("Provider returned invalid image bytes: {e}"))?;
    let width = img.width();
    let height = img.height();
    let reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok();
    let is_png = reader
        .and_then(|r| r.format())
        .map(|f| f == ImageFormat::Png)
        .unwrap_or(false);

    if is_png {
        return Ok((bytes.to_vec(), width, height));
    }

    let mut png_bytes = Vec::new();
    img.write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
        .map_err(|e| format!("Failed to encode generated image as PNG: {e}"))?;
    Ok((png_bytes, width, height))
}

fn build_result(
    png_bytes: &[u8],
    width: u32,
    height: u32,
    seed: i64,
    provider: AiProviderKind,
    model: String,
    started: Instant,
) -> AiGenerateResult {
    let png_base64 = STANDARD.encode(png_bytes);
    let data_url = format!("data:image/png;base64,{png_base64}");
    AiGenerateResult {
        png_base64,
        data_url,
        width,
        height,
        seed,
        provider,
        model,
        elapsed_ms: started.elapsed().as_millis() as u64,
    }
}

fn parse_a1111_models(value: &Value) -> Vec<String> {
    let Some(arr) = value.as_array() else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|item| {
            item.get("title")
                .or_else(|| item.get("model_name"))
                .and_then(Value::as_str)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .collect()
}

fn parse_comfy_checkpoints(value: &Value) -> Vec<String> {
    value
        .pointer("/CheckpointLoaderSimple/input/required/ckpt_name/0")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

fn parse_sdcpp_models(value: &Value) -> Vec<String> {
    let arr = value
        .get("data")
        .and_then(Value::as_array)
        .or_else(|| value.as_array());
    let Some(items) = arr else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| {
            if let Some(s) = item.as_str() {
                return Some(s.trim().to_string()).filter(|v| !v.is_empty());
            }
            item.get("id")
                .or_else(|| item.get("name"))
                .and_then(Value::as_str)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .collect()
}

fn extract_a1111_seed(body: &Value, fallback: i64) -> i64 {
    if let Some(info_str) = body.get("info").and_then(Value::as_str) {
        if let Ok(info_json) = serde_json::from_str::<Value>(info_str) {
            if let Some(seed) = info_json.get("seed").and_then(Value::as_i64) {
                return seed;
            }
        }
    }
    if let Some(seed) = body
        .pointer("/parameters/seed")
        .and_then(Value::as_i64)
    {
        return seed;
    }
    fallback
}

fn build_comfy_workflow(
    params: &NormalizedParams,
    checkpoint: &str,
    sampler: &str,
    seed: i64,
) -> Value {
    let effective_seed = if seed < 0 {
        (Uuid::new_v4().as_u128() & 0x7FFF_FFFF) as i64
    } else {
        seed
    };

    json!({
        "1": {
            "class_type": "CheckpointLoaderSimple",
            "inputs": { "ckpt_name": checkpoint }
        },
        "2": {
            "class_type": "CLIPTextEncode",
            "inputs": {
                "text": params.prompt,
                "clip": ["1", 1]
            }
        },
        "3": {
            "class_type": "CLIPTextEncode",
            "inputs": {
                "text": params.negative_prompt,
                "clip": ["1", 1]
            }
        },
        "4": {
            "class_type": "EmptyLatentImage",
            "inputs": {
                "width": params.width,
                "height": params.height,
                "batch_size": 1
            }
        },
        "5": {
            "class_type": "KSampler",
            "inputs": {
                "seed": effective_seed,
                "steps": params.steps,
                "cfg": params.cfg_scale,
                "sampler_name": sampler,
                "scheduler": "normal",
                "denoise": 1.0,
                "model": ["1", 0],
                "positive": ["2", 0],
                "negative": ["3", 0],
                "latent_image": ["4", 0]
            }
        },
        "6": {
            "class_type": "VAEDecode",
            "inputs": {
                "samples": ["5", 0],
                "vae": ["1", 2]
            }
        },
        "7": {
            "class_type": "SaveImage",
            "inputs": {
                "filename_prefix": "noven_photo",
                "images": ["6", 0]
            }
        }
    })
}

async fn check_health_with_timeout(
    provider: AiProviderKind,
    endpoint_url: Option<String>,
    cli_binary_path: Option<String>,
    timeout: Duration,
) -> AiProviderHealth {
    if provider == AiProviderKind::Sdcpp {
        if let Some(bin) = cli_binary_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let bin_path = Path::new(bin);
            if bin_path.is_file() {
                return AiProviderHealth {
                    provider,
                    endpoint_url: format!("cli:{bin}"),
                    reachable: true,
                    models: Vec::new(),
                    message: "SD.cpp CLI binary found and ready.".to_string(),
                };
            }
            return AiProviderHealth {
                provider,
                endpoint_url: format!("cli:{bin}"),
                reachable: false,
                models: Vec::new(),
                message: format!("SD.cpp CLI binary not found at '{bin}'."),
            };
        }
    }

    let endpoint = match resolve_endpoint(provider, endpoint_url.as_deref()) {
        Ok(url) => url,
        Err(err) => {
            return AiProviderHealth {
                provider,
                endpoint_url: endpoint_url.unwrap_or_default(),
                reachable: false,
                models: Vec::new(),
                message: err,
            };
        }
    };

    let client = match build_http_client(timeout) {
        Ok(c) => c,
        Err(err) => {
            return AiProviderHealth {
                provider,
                endpoint_url: endpoint,
                reachable: false,
                models: Vec::new(),
                message: err,
            };
        }
    };

    match provider {
        AiProviderKind::A1111 => {
            let url = format!("{endpoint}/sdapi/v1/sd-models");
            match client.get(&url).send().await {
                Ok(resp) if resp.status().is_success() => {
                    let models = resp
                        .json::<Value>()
                        .await
                        .ok()
                        .map(|v| parse_a1111_models(&v))
                        .unwrap_or_default();
                    let count = models.len();
                    AiProviderHealth {
                        provider,
                        endpoint_url: endpoint,
                        reachable: true,
                        models,
                        message: format!("Connected ({count} model(s) available)."),
                    }
                }
                Ok(resp) => AiProviderHealth {
                    provider,
                    endpoint_url: endpoint,
                    reachable: false,
                    models: Vec::new(),
                    message: format!("HTTP {} from /sdapi/v1/sd-models", resp.status()),
                },
                Err(err) => AiProviderHealth {
                    provider,
                    endpoint_url: endpoint,
                    reachable: false,
                    models: Vec::new(),
                    message: format!("Unreachable: {err}"),
                },
            }
        }
        AiProviderKind::Comfyui => {
            let info_url = format!("{endpoint}/object_info/CheckpointLoaderSimple");
            if let Ok(resp) = client.get(&info_url).send().await {
                if resp.status().is_success() {
                    let models = resp
                        .json::<Value>()
                        .await
                        .ok()
                        .map(|v| parse_comfy_checkpoints(&v))
                        .unwrap_or_default();
                    let count = models.len();
                    return AiProviderHealth {
                        provider,
                        endpoint_url: endpoint,
                        reachable: true,
                        models,
                        message: format!("Connected ({count} checkpoint(s) available)."),
                    };
                }
            }

            let stats_url = format!("{endpoint}/system_stats");
            match client.get(&stats_url).send().await {
                Ok(resp) if resp.status().is_success() => AiProviderHealth {
                    provider,
                    endpoint_url: endpoint,
                    reachable: true,
                    models: Vec::new(),
                    message: "Connected to ComfyUI (/system_stats ok).".to_string(),
                },
                Ok(resp) => AiProviderHealth {
                    provider,
                    endpoint_url: endpoint,
                    reachable: false,
                    models: Vec::new(),
                    message: format!("HTTP {} from ComfyUI", resp.status()),
                },
                Err(err) => AiProviderHealth {
                    provider,
                    endpoint_url: endpoint,
                    reachable: false,
                    models: Vec::new(),
                    message: format!("Unreachable: {err}"),
                },
            }
        }
        AiProviderKind::Sdcpp => {
            let models_url = format!("{endpoint}/v1/models");
            if let Ok(resp) = client.get(&models_url).send().await {
                if resp.status().is_success() {
                    let models = resp
                        .json::<Value>()
                        .await
                        .ok()
                        .map(|v| parse_sdcpp_models(&v))
                        .unwrap_or_default();
                    return AiProviderHealth {
                        provider,
                        endpoint_url: endpoint,
                        reachable: true,
                        models,
                        message: "Connected to SD.cpp HTTP server.".to_string(),
                    };
                }
            }

            let health_url = format!("{endpoint}/health");
            match client.get(&health_url).send().await {
                Ok(resp) if resp.status().is_success() => AiProviderHealth {
                    provider,
                    endpoint_url: endpoint,
                    reachable: true,
                    models: Vec::new(),
                    message: "Connected to SD.cpp HTTP server (/health ok).".to_string(),
                },
                Ok(resp) => AiProviderHealth {
                    provider,
                    endpoint_url: endpoint,
                    reachable: false,
                    models: Vec::new(),
                    message: format!("HTTP {} from SD.cpp server", resp.status()),
                },
                Err(err) => AiProviderHealth {
                    provider,
                    endpoint_url: endpoint,
                    reachable: false,
                    models: Vec::new(),
                    message: format!("Unreachable: {err}"),
                },
            }
        }
    }
}

pub async fn check_provider_health(
    provider: AiProviderKind,
    endpoint_url: Option<String>,
    cli_binary_path: Option<String>,
) -> AiProviderHealth {
    check_health_with_timeout(
        provider,
        endpoint_url,
        cli_binary_path,
        Duration::from_secs(5),
    )
    .await
}

pub async fn detect_local_providers() -> Vec<AiProviderHealth> {
    let timeout = Duration::from_millis(DETECT_TIMEOUT_MS);
    let (comfy, a1111, sdcpp) = tokio::join!(
        check_health_with_timeout(AiProviderKind::Comfyui, None, None, timeout),
        check_health_with_timeout(AiProviderKind::A1111, None, None, timeout),
        check_health_with_timeout(AiProviderKind::Sdcpp, None, None, timeout),
    );
    vec![comfy, a1111, sdcpp]
}

async fn generate_a1111(
    client: &Client,
    endpoint: &str,
    req: &AiGenerateRequest,
    params: &NormalizedParams,
    started: Instant,
) -> Result<AiGenerateResult, String> {
    let mut payload = json!({
        "prompt": params.prompt,
        "negative_prompt": params.negative_prompt,
        "width": params.width,
        "height": params.height,
        "steps": params.steps,
        "cfg_scale": params.cfg_scale,
        "seed": params.seed,
    });

    if let Some(sampler) = req.sampler.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        payload["sampler_name"] = Value::String(sampler.to_string());
    }
    if let Some(ckpt) = req
        .checkpoint
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        payload["override_settings"] = json!({ "sd_model_checkpoint": ckpt });
    }

    let url = format!("{endpoint}/sdapi/v1/txt2img");
    let resp = client
        .post(&url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("A1111 request failed: {e}"))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("A1111 returned HTTP {status}: {body}"));
    }

    let body = resp
        .json::<Value>()
        .await
        .map_err(|e| format!("Failed to parse A1111 response JSON: {e}"))?;
    let image_b64 = body
        .get("images")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .and_then(Value::as_str)
        .ok_or_else(|| "A1111 response missing images[0]".to_string())?;

    let raw_bytes = STANDARD
        .decode(strip_data_url_prefix(image_b64))
        .map_err(|e| format!("Failed to decode A1111 base64 image: {e}"))?;
    let (png_bytes, width, height) = validate_and_reencode_png(&raw_bytes)?;
    let seed = extract_a1111_seed(&body, params.seed);
    let model = req
        .checkpoint
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("default")
        .to_string();

    Ok(build_result(
        &png_bytes,
        width,
        height,
        seed,
        AiProviderKind::A1111,
        model,
        started,
    ))
}

async fn resolve_comfy_checkpoint(
    client: &Client,
    endpoint: &str,
    requested: Option<&str>,
) -> String {
    if let Some(ckpt) = requested.map(str::trim).filter(|s| !s.is_empty()) {
        return ckpt.to_string();
    }
    let info_url = format!("{endpoint}/object_info/CheckpointLoaderSimple");
    if let Ok(resp) = client.get(&info_url).send().await {
        if resp.status().is_success() {
            if let Ok(val) = resp.json::<Value>().await {
                if let Some(first) = parse_comfy_checkpoints(&val).into_iter().next() {
                    return first;
                }
            }
        }
    }
    "v1-5-pruned-emaonly.safetensors".to_string()
}

fn find_comfy_output_image(history_entry: &Value) -> Option<(String, String, String)> {
    let outputs = history_entry.get("outputs")?.as_object()?;
    for node_output in outputs.values() {
        let Some(images) = node_output.get("images").and_then(Value::as_array) else {
            continue;
        };
        for img in images {
            let Some(filename) = img.get("filename").and_then(Value::as_str) else {
                continue;
            };
            let subfolder = img
                .get("subfolder")
                .and_then(Value::as_str)
                .unwrap_or("");
            let img_type = img
                .get("type")
                .and_then(Value::as_str)
                .unwrap_or("output");
            return Some((
                filename.to_string(),
                subfolder.to_string(),
                img_type.to_string(),
            ));
        }
    }
    None
}

async fn generate_comfyui(
    client: &Client,
    endpoint: &str,
    req: &AiGenerateRequest,
    params: &NormalizedParams,
    started: Instant,
) -> Result<AiGenerateResult, String> {
    let checkpoint = resolve_comfy_checkpoint(client, endpoint, req.checkpoint.as_deref()).await;
    let sampler = req
        .sampler
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("euler");
    let used_seed = if params.seed < 0 {
        (Uuid::new_v4().as_u128() & 0x7FFF_FFFF) as i64
    } else {
        params.seed
    };

    let workflow = build_comfy_workflow(params, &checkpoint, sampler, used_seed);
    let submit_url = format!("{endpoint}/prompt");
    let submit_resp = client
        .post(&submit_url)
        .json(&json!({ "prompt": workflow, "client_id": "noven-photo" }))
        .send()
        .await
        .map_err(|e| format!("ComfyUI /prompt request failed: {e}"))?;
    if !submit_resp.status().is_success() {
        let status = submit_resp.status();
        let body = submit_resp.text().await.unwrap_or_default();
        return Err(format!("ComfyUI /prompt returned HTTP {status}: {body}"));
    }

    let submit_json = submit_resp
        .json::<Value>()
        .await
        .map_err(|e| format!("Failed to parse ComfyUI /prompt response: {e}"))?;
    let prompt_id = submit_json
        .get("prompt_id")
        .and_then(Value::as_str)
        .ok_or_else(|| "ComfyUI /prompt response missing prompt_id".to_string())?
        .to_string();

    let history_url = format!("{endpoint}/history/{prompt_id}");
    let deadline = Instant::now() + params.timeout;

    let (filename, subfolder, img_type) = loop {
        if Instant::now() >= deadline {
            return Err(format!(
                "ComfyUI generation timed out after {}s for prompt_id={prompt_id}",
                params.timeout.as_secs()
            ));
        }

        match client.get(&history_url).send().await {
            Ok(resp) if resp.status().is_success() => {
                if let Ok(history) = resp.json::<Value>().await {
                    if let Some(entry) = history.get(&prompt_id) {
                        if let Some(status_str) =
                            entry.pointer("/status/status_str").and_then(Value::as_str)
                        {
                            if status_str.eq_ignore_ascii_case("error") {
                                return Err(format!(
                                    "ComfyUI reported generation error for prompt_id={prompt_id}"
                                ));
                            }
                        }
                        if let Some(meta) = find_comfy_output_image(entry) {
                            break meta;
                        }
                    }
                }
            }
            _ => {}
        }

        tokio::time::sleep(Duration::from_millis(COMFY_POLL_INTERVAL_MS)).await;
    };

    let view_url = format!("{endpoint}/view");
    let view_resp = client
        .get(&view_url)
        .query(&[
            ("filename", filename.as_str()),
            ("subfolder", subfolder.as_str()),
            ("type", img_type.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("ComfyUI /view download failed: {e}"))?;
    if !view_resp.status().is_success() {
        return Err(format!("ComfyUI /view returned HTTP {}", view_resp.status()));
    }

    let raw_bytes = view_resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read ComfyUI image bytes: {e}"))?;
    let (png_bytes, width, height) = validate_and_reencode_png(&raw_bytes)?;

    Ok(build_result(
        &png_bytes,
        width,
        height,
        used_seed,
        AiProviderKind::Comfyui,
        checkpoint,
        started,
    ))
}

async fn generate_sdcpp_http(
    client: &Client,
    endpoint: &str,
    req: &AiGenerateRequest,
    params: &NormalizedParams,
    started: Instant,
) -> Result<AiGenerateResult, String> {
    let model = req
        .checkpoint
        .as_deref()
        .or(req.model_path.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("sdcpp")
        .to_string();

    let v1_url = format!("{endpoint}/v1/images/generations");
    let v1_payload = json!({
        "prompt": params.prompt,
        "negative_prompt": params.negative_prompt,
        "size": format!("{}x{}", params.width, params.height),
        "n": 1,
        "response_format": "b64_json",
        "steps": params.steps,
        "cfg_scale": params.cfg_scale,
        "seed": params.seed,
    });

    if let Ok(resp) = client.post(&v1_url).json(&v1_payload).send().await {
        if resp.status().is_success() {
            let body = resp
                .json::<Value>()
                .await
                .map_err(|e| format!("Failed to parse SD.cpp /v1/images/generations response: {e}"))?;
            if let Some(b64) = body
                .pointer("/data/0/b64_json")
                .and_then(Value::as_str)
            {
                let raw_bytes = STANDARD
                    .decode(strip_data_url_prefix(b64))
                    .map_err(|e| format!("Failed to decode SD.cpp b64_json image: {e}"))?;
                let (png_bytes, width, height) = validate_and_reencode_png(&raw_bytes)?;
                return Ok(build_result(
                    &png_bytes,
                    width,
                    height,
                    params.seed,
                    AiProviderKind::Sdcpp,
                    model,
                    started,
                ));
            }
            return Err("SD.cpp /v1/images/generations response missing data[0].b64_json".to_string());
        }
    }

    // Fallback to A1111-compatible endpoint exposed by some sd-server builds.
    let mut fallback = generate_a1111(client, endpoint, req, params, started).await?;
    fallback.provider = AiProviderKind::Sdcpp;
    fallback.model = model;
    Ok(fallback)
}

async fn generate_sdcpp_cli(
    cli_binary_path: &str,
    req: &AiGenerateRequest,
    params: &NormalizedParams,
    started: Instant,
) -> Result<AiGenerateResult, String> {
    let model_path = req
        .model_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "SD.cpp CLI mode requires a non-empty modelPath".to_string())?;

    let tmp_output = std::env::temp_dir().join(format!("noven_photo_sdcpp_{}.png", Uuid::new_v4()));

    let mut args = vec![
        "-m".to_string(),
        model_path.to_string(),
        "-p".to_string(),
        params.prompt.clone(),
        "-W".to_string(),
        params.width.to_string(),
        "-H".to_string(),
        params.height.to_string(),
        "--steps".to_string(),
        params.steps.to_string(),
        "--cfg-scale".to_string(),
        format!("{:.2}", params.cfg_scale),
        "-s".to_string(),
        params.seed.to_string(),
        "-o".to_string(),
        tmp_output.to_string_lossy().into_owned(),
    ];
    if !params.negative_prompt.is_empty() {
        args.push("-n".to_string());
        args.push(params.negative_prompt.clone());
    }

    let run_result = tokio::time::timeout(
        params.timeout,
        Command::new(cli_binary_path).args(&args).output(),
    )
    .await;

    let read_result = (async {
        let output = run_result
            .map_err(|_| format!("SD.cpp CLI timed out after {}s", params.timeout.as_secs()))?
            .map_err(|e| format!("Failed to spawn SD.cpp CLI '{cli_binary_path}': {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!(
                "SD.cpp CLI exited with {}: {}",
                output.status,
                stderr.trim()
            ));
        }
        let raw_bytes = tokio::fs::read(&tmp_output)
            .await
            .map_err(|e| format!("Failed to read SD.cpp output image: {e}"))?;
        validate_and_reencode_png(&raw_bytes)
    })
    .await;

    let _ = tokio::fs::remove_file(&tmp_output).await;

    let (png_bytes, width, height) = read_result?;
    let model_name = Path::new(model_path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(model_path)
        .to_string();

    Ok(build_result(
        &png_bytes,
        width,
        height,
        params.seed,
        AiProviderKind::Sdcpp,
        model_name,
        started,
    ))
}

pub async fn generate_image(req: AiGenerateRequest) -> Result<AiGenerateResult, String> {
    let started = Instant::now();
    let params = normalize_params(&req)?;

    if req.provider == AiProviderKind::Sdcpp {
        if let Some(cli_bin) = req
            .cli_binary_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return generate_sdcpp_cli(cli_bin, &req, &params, started).await;
        }
    }

    let endpoint = resolve_endpoint(req.provider, req.endpoint_url.as_deref())?;
    let client = build_http_client(params.timeout)?;

    match req.provider {
        AiProviderKind::A1111 => generate_a1111(&client, &endpoint, &req, &params, started).await,
        AiProviderKind::Comfyui => {
            generate_comfyui(&client, &endpoint, &req, &params, started).await
        }
        AiProviderKind::Sdcpp => {
            generate_sdcpp_http(&client, &endpoint, &req, &params, started).await
        }
    }
}

#[tauri::command]
pub async fn ai_check_provider_health(
    provider: AiProviderKind,
    endpoint_url: Option<String>,
    cli_binary_path: Option<String>,
) -> Result<AiProviderHealth, String> {
    Ok(check_provider_health(provider, endpoint_url, cli_binary_path).await)
}

#[tauri::command]
pub async fn ai_detect_local_providers() -> Result<Vec<AiProviderHealth>, String> {
    Ok(detect_local_providers().await)
}

#[tauri::command]
pub async fn ai_generate_image(request: AiGenerateRequest) -> Result<AiGenerateResult, String> {
    generate_image(request).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::extract::{Path as AxumPath, Query};
    use axum::http::StatusCode;
    use axum::routing::{get, post};
    use axum::{Json, Router};
    use std::collections::HashMap;
    use tokio::net::TcpListener;

    fn make_tiny_png(width: u32, height: u32, rgba: [u8; 4]) -> Vec<u8> {
        let mut buf = Vec::new();
        let img = image::RgbaImage::from_pixel(width, height, image::Rgba(rgba));
        img.write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)
            .unwrap();
        buf
    }

    async fn spawn_mock_server(app: Router) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        format!("http://{addr}")
    }

    #[test]
    fn test_validation_rejections_and_clamping() {
        assert!(validate_endpoint_url("").is_err());
        assert!(validate_endpoint_url("file:///etc/passwd").is_err());
        assert!(validate_endpoint_url("ftp://127.0.0.1:8188").is_err());
        assert!(validate_endpoint_url("http://").is_err());
        assert_eq!(
            validate_endpoint_url("http://127.0.0.1:8188/").unwrap(),
            "http://127.0.0.1:8188"
        );

        let empty_prompt_req = AiGenerateRequest {
            provider: AiProviderKind::A1111,
            endpoint_url: None,
            cli_binary_path: None,
            model_path: None,
            prompt: "   ".to_string(),
            negative_prompt: None,
            width: 512,
            height: 512,
            steps: 20,
            cfg_scale: 7.0,
            seed: -1,
            checkpoint: None,
            sampler: None,
            timeout_secs: None,
        };
        assert!(normalize_params(&empty_prompt_req).is_err());

        let clamp_req = AiGenerateRequest {
            prompt: "studio chair".to_string(),
            width: 12,
            height: 4096,
            steps: 999,
            cfg_scale: 99.0,
            ..empty_prompt_req
        };
        let norm = normalize_params(&clamp_req).unwrap();
        assert_eq!(norm.width, 64);
        assert_eq!(norm.height, 2048);
        assert_eq!(norm.steps, 100);
        assert_eq!(norm.cfg_scale, 30.0);

        assert_eq!(clamp_and_round_dim(515), 512);
        assert_eq!(clamp_and_round_dim(517), 520);
    }

    #[tokio::test]
    async fn test_a1111_health_and_generate() {
        let png = make_tiny_png(16, 16, [99, 102, 241, 255]);
        let png_b64 = STANDARD.encode(&png);
        let png_b64_clone = png_b64.clone();

        let app = Router::new()
            .route(
                "/sdapi/v1/sd-models",
                get(|| async {
                    Json(json!([
                        { "title": "dreamshaper_8.safetensors", "model_name": "dreamshaper_8" }
                    ]))
                }),
            )
            .route(
                "/sdapi/v1/txt2img",
                post(move |Json(payload): Json<Value>| {
                    let b64 = format!("data:image/png;base64,{}", png_b64_clone);
                    async move {
                        assert_eq!(payload["prompt"], "matte dark icon");
                        assert_eq!(payload["width"], 512);
                        Json(json!({
                            "images": [b64],
                            "info": "{\"seed\": 4242}"
                        }))
                    }
                }),
            );

        let base_url = spawn_mock_server(app).await;
        let health = check_provider_health(AiProviderKind::A1111, Some(base_url.clone()), None).await;
        assert!(health.reachable);
        assert_eq!(health.models, vec!["dreamshaper_8.safetensors"]);

        let result = generate_image(AiGenerateRequest {
            provider: AiProviderKind::A1111,
            endpoint_url: Some(base_url),
            cli_binary_path: None,
            model_path: None,
            prompt: "matte dark icon".to_string(),
            negative_prompt: Some("blurry".to_string()),
            width: 512,
            height: 512,
            steps: 10,
            cfg_scale: 7.0,
            seed: -1,
            checkpoint: Some("dreamshaper_8.safetensors".to_string()),
            sampler: None,
            timeout_secs: Some(15),
        })
        .await
        .unwrap();

        assert_eq!(result.provider, AiProviderKind::A1111);
        assert_eq!(result.width, 16);
        assert_eq!(result.height, 16);
        assert_eq!(result.seed, 4242);
        assert_eq!(result.model, "dreamshaper_8.safetensors");
        assert!(result.data_url.starts_with("data:image/png;base64,"));
        assert_eq!(result.png_base64, png_b64);
    }

    #[tokio::test]
    async fn test_comfyui_health_and_generate_flow() {
        let png = make_tiny_png(24, 12, [16, 185, 129, 255]);

        let app = Router::new()
            .route(
                "/object_info/CheckpointLoaderSimple",
                get(|| async {
                    Json(json!({
                        "CheckpointLoaderSimple": {
                            "input": {
                                "required": {
                                    "ckpt_name": [["sdxl_base.safetensors", "flux_dev.safetensors"]]
                                }
                            }
                        }
                    }))
                }),
            )
            .route(
                "/prompt",
                post(|Json(body): Json<Value>| async move {
                    assert!(body["prompt"]["1"]["class_type"] == "CheckpointLoaderSimple");
                    assert!(body["prompt"]["5"]["class_type"] == "KSampler");
                    assert!(body["prompt"]["7"]["class_type"] == "SaveImage");
                    Json(json!({ "prompt_id": "job-123" }))
                }),
            )
            .route(
                "/history/:id",
                get(|AxumPath(id): AxumPath<String>| async move {
                    if id == "job-123" {
                        Json(json!({
                            "job-123": {
                                "status": { "status_str": "success" },
                                "outputs": {
                                    "7": {
                                        "images": [{
                                            "filename": "noven_0001.png",
                                            "subfolder": "out",
                                            "type": "output"
                                        }]
                                    }
                                }
                            }
                        }))
                    } else {
                        Json(json!({}))
                    }
                }),
            )
            .route(
                "/view",
                get(move |Query(q): Query<HashMap<String, String>>| {
                    let bytes = png.clone();
                    async move {
                        if q.get("filename").map(String::as_str) == Some("noven_0001.png")
                            && q.get("subfolder").map(String::as_str) == Some("out")
                            && q.get("type").map(String::as_str) == Some("output")
                        {
                            (StatusCode::OK, [("content-type", "image/png")], bytes)
                        } else {
                            (StatusCode::NOT_FOUND, [("content-type", "text/plain")], Vec::new())
                        }
                    }
                }),
            );

        let base_url = spawn_mock_server(app).await;
        let health =
            check_provider_health(AiProviderKind::Comfyui, Some(base_url.clone()), None).await;
        assert!(health.reachable);
        assert_eq!(health.models[0], "sdxl_base.safetensors");

        let result = generate_image(AiGenerateRequest {
            provider: AiProviderKind::Comfyui,
            endpoint_url: Some(base_url),
            cli_binary_path: None,
            model_path: None,
            prompt: "minimal logo".to_string(),
            negative_prompt: None,
            width: 512,
            height: 512,
            steps: 12,
            cfg_scale: 6.5,
            seed: 99,
            checkpoint: None,
            sampler: None,
            timeout_secs: Some(15),
        })
        .await
        .unwrap();

        assert_eq!(result.provider, AiProviderKind::Comfyui);
        assert_eq!(result.width, 24);
        assert_eq!(result.height, 12);
        assert_eq!(result.seed, 99);
        assert_eq!(result.model, "sdxl_base.safetensors");
    }

    #[tokio::test]
    async fn test_sdcpp_http_health_and_generate() {
        let png = make_tiny_png(8, 8, [255, 255, 255, 255]);
        let png_b64 = STANDARD.encode(&png);
        let b64_clone = png_b64.clone();

        let app = Router::new()
            .route(
                "/v1/models",
                get(|| async {
                    Json(json!({ "data": [{ "id": "sd-turbo-q4.gguf" }] }))
                }),
            )
            .route(
                "/v1/images/generations",
                post(move |Json(payload): Json<Value>| {
                    let b64 = b64_clone.clone();
                    async move {
                        assert_eq!(payload["size"], "512x512");
                        Json(json!({ "data": [{ "b64_json": b64 }] }))
                    }
                }),
            );

        let base_url = spawn_mock_server(app).await;
        let health = check_provider_health(AiProviderKind::Sdcpp, Some(base_url.clone()), None).await;
        assert!(health.reachable);
        assert_eq!(health.models, vec!["sd-turbo-q4.gguf"]);

        let result = generate_image(AiGenerateRequest {
            provider: AiProviderKind::Sdcpp,
            endpoint_url: Some(base_url),
            cli_binary_path: None,
            model_path: None,
            prompt: "wireframe icon".to_string(),
            negative_prompt: None,
            width: 512,
            height: 512,
            steps: 4,
            cfg_scale: 1.5,
            seed: 7,
            checkpoint: Some("sd-turbo-q4.gguf".to_string()),
            sampler: None,
            timeout_secs: Some(15),
        })
        .await
        .unwrap();

        assert_eq!(result.provider, AiProviderKind::Sdcpp);
        assert_eq!(result.width, 8);
        assert_eq!(result.height, 8);
        assert_eq!(result.model, "sd-turbo-q4.gguf");
        assert_eq!(result.png_base64, png_b64);
    }

    #[tokio::test]
    async fn test_rejects_file_endpoint_on_generate() {
        let err = generate_image(AiGenerateRequest {
            provider: AiProviderKind::A1111,
            endpoint_url: Some("file:///tmp/bad".to_string()),
            cli_binary_path: None,
            model_path: None,
            prompt: "test".to_string(),
            negative_prompt: None,
            width: 512,
            height: 512,
            steps: 10,
            cfg_scale: 7.0,
            seed: -1,
            checkpoint: None,
            sampler: None,
            timeout_secs: None,
        })
        .await
        .unwrap_err();
        assert!(err.contains("http://"));
    }
}
