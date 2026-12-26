use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::PathBuf;

pub const RMBG_MODEL_NAME: &str = "rmbg-1.4.onnx";
pub const RMBG_EXPECTED_SIZE_BYTES: u64 = 44_000_000;
pub const RMBG_DOWNLOAD_URL: &str =
    "https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model_quantized.onnx";

const MAX_RGBA_DISTANCE: f32 = 510.0; // sqrt(4 * 255^2)
const MAX_RGB_DISTANCE: f32 = 441.672_94; // sqrt(3 * 255^2)
const MAX_FEATHER_RADIUS: f32 = 64.0;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BgRemovalResult {
    pub rgba_base64: String,
    pub width: u32,
    pub height: u32,
    pub selected_pixels: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RmbgModelStatus {
    pub installed: bool,
    pub model_name: String,
    pub model_path: String,
    pub size_bytes: u64,
    pub download_url: Option<String>,
}

fn validate_rgba_buffer(rgba: &[u8], width: u32, height: u32) -> Result<usize, String> {
    if width == 0 || height == 0 {
        return Err("Image dimensions must be greater than zero".to_string());
    }
    let pixel_count = (width as usize)
        .checked_mul(height as usize)
        .ok_or_else(|| "Image dimensions overflow usize".to_string())?;
    let expected_len = pixel_count
        .checked_mul(4)
        .ok_or_else(|| "RGBA buffer size overflows usize".to_string())?;
    if rgba.len() != expected_len {
        return Err(format!(
            "Invalid RGBA buffer length: expected {expected_len} bytes for {width}x{height}, got {}",
            rgba.len()
        ));
    }
    Ok(pixel_count)
}

#[inline]
fn rgba_distance(a: [u8; 4], b: [u8; 4]) -> f32 {
    let dr = f32::from(a[0]) - f32::from(b[0]);
    let dg = f32::from(a[1]) - f32::from(b[1]);
    let db = f32::from(a[2]) - f32::from(b[2]);
    let da = f32::from(a[3]) - f32::from(b[3]);
    (dr * dr + dg * dg + db * db + da * da).sqrt()
}

#[inline]
fn rgb_distance(a: [u8; 3], b: [u8; 3]) -> f32 {
    let dr = f32::from(a[0]) - f32::from(b[0]);
    let dg = f32::from(a[1]) - f32::from(b[1]);
    let db = f32::from(a[2]) - f32::from(b[2]);
    (dr * dr + dg * dg + db * db).sqrt()
}

#[inline]
fn pixel_rgba(rgba: &[u8], idx: usize) -> [u8; 4] {
    let o = idx * 4;
    [rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3]]
}

#[inline]
fn pixel_rgb(rgba: &[u8], idx: usize) -> [u8; 3] {
    let o = idx * 4;
    [rgba[o], rgba[o + 1], rgba[o + 2]]
}

fn box_blur_mask(mask: &[f32], width: usize, height: usize, radius: usize) -> Vec<f32> {
    if radius == 0 {
        return mask.to_vec();
    }

    let mut horiz = vec![0.0_f64; width * height];
    let mut prefix = vec![0.0_f64; width + 1];

    // Horizontal pass
    for y in 0..height {
        let row_offset = y * width;
        prefix[0] = 0.0;
        for x in 0..width {
            prefix[x + 1] = prefix[x] + f64::from(mask[row_offset + x]);
        }
        for x in 0..width {
            let start = x.saturating_sub(radius);
            let end = (x + radius + 1).min(width);
            let count = (end - start) as f64;
            horiz[row_offset + x] = (prefix[end] - prefix[start]) / count;
        }
    }

    // Vertical pass
    let mut out = vec![0.0_f32; width * height];
    let mut col_prefix = vec![0.0_f64; height + 1];
    for x in 0..width {
        col_prefix[0] = 0.0;
        for y in 0..height {
            col_prefix[y + 1] = col_prefix[y] + horiz[y * width + x];
        }
        for y in 0..height {
            let start = y.saturating_sub(radius);
            let end = (y + radius + 1).min(height);
            let count = (end - start) as f64;
            out[y * width + x] = ((col_prefix[end] - col_prefix[start]) / count) as f32;
        }
    }

    out
}

fn apply_anti_alias(mask: &[f32], selected: &[bool], width: usize, height: usize) -> Vec<f32> {
    let mut out = mask.to_vec();
    for y in 0..height {
        for x in 0..width {
            let idx = y * width + x;
            if !selected[idx] {
                continue;
            }
            let mut total_neighbors = 0_u8;
            let mut selected_neighbors = 0_u8;

            if x > 0 {
                total_neighbors += 1;
                if selected[idx - 1] {
                    selected_neighbors += 1;
                }
            }
            if x + 1 < width {
                total_neighbors += 1;
                if selected[idx + 1] {
                    selected_neighbors += 1;
                }
            }
            if y > 0 {
                total_neighbors += 1;
                if selected[idx - width] {
                    selected_neighbors += 1;
                }
            }
            if y + 1 < height {
                total_neighbors += 1;
                if selected[idx + width] {
                    selected_neighbors += 1;
                }
            }

            if total_neighbors > 0 && selected_neighbors < total_neighbors {
                let ratio = f32::from(selected_neighbors) / f32::from(total_neighbors);
                // Soften the 1px inner edge smoothly without erasing adjacent foreground.
                out[idx] *= 0.5 + 0.5 * ratio;
            }
        }
    }
    out
}

fn apply_erase_mask(
    rgba: &[u8],
    selected: &[bool],
    width: usize,
    height: usize,
    feather_px: f32,
    anti_alias: bool,
) -> Vec<u8> {
    let mut mask: Vec<f32> = selected
        .iter()
        .map(|&is_selected| if is_selected { 1.0 } else { 0.0 })
        .collect();

    if feather_px.is_finite() && feather_px > 0.0 {
        let clamped = feather_px.min(MAX_FEATHER_RADIUS);
        let radius = clamped.ceil() as usize;
        let blurred = box_blur_mask(&mask, width, height, radius);
        let blend = if radius > 1 {
            1.0
        } else {
            clamped.clamp(0.0, 1.0)
        };
        for (m, b) in mask.iter_mut().zip(blurred.iter()) {
            *m = *m * (1.0 - blend) + *b * blend;
        }
    } else if anti_alias {
        mask = apply_anti_alias(&mask, selected, width, height);
    }

    let mut out = rgba.to_vec();
    for (i, &erase_strength) in mask.iter().enumerate() {
        let s = erase_strength.clamp(0.0, 1.0);
        if s <= 0.0 {
            continue;
        }
        let alpha_idx = i * 4 + 3;
        let orig_alpha = f32::from(out[alpha_idx]);
        let new_alpha = (orig_alpha * (1.0 - s)).round().clamp(0.0, 255.0) as u8;
        out[alpha_idx] = new_alpha;
    }

    out
}

#[allow(clippy::too_many_arguments)]
pub fn magic_wand_clear_rgba(
    rgba: &[u8],
    width: u32,
    height: u32,
    start_x: u32,
    start_y: u32,
    tolerance: u8,
    contiguous: bool,
    feather_px: f32,
    anti_alias: bool,
) -> Result<(Vec<u8>, usize), String> {
    let pixel_count = validate_rgba_buffer(rgba, width, height)?;
    if start_x >= width || start_y >= height {
        return Err(format!(
            "Seed point ({start_x}, {start_y}) is out of bounds for {width}x{height}"
        ));
    }

    let w = width as usize;
    let h = height as usize;
    let seed_idx = (start_y as usize) * w + (start_x as usize);
    let seed_color = pixel_rgba(rgba, seed_idx);
    let threshold = (f32::from(tolerance) / 255.0) * MAX_RGBA_DISTANCE;

    let mut selected = vec![false; pixel_count];

    if contiguous {
        let mut visited = vec![false; pixel_count];
        let mut queue = VecDeque::new();
        visited[seed_idx] = true;
        selected[seed_idx] = true;
        queue.push_back((start_x as usize, start_y as usize));

        while let Some((x, y)) = queue.pop_front() {
            let neighbors = [
                x.checked_sub(1).map(|nx| (nx, y)),
                (x + 1 < w).then_some((x + 1, y)),
                y.checked_sub(1).map(|ny| (x, ny)),
                (y + 1 < h).then_some((x, y + 1)),
            ];

            for (nx, ny) in neighbors.into_iter().flatten() {
                let n_idx = ny * w + nx;
                if visited[n_idx] {
                    continue;
                }
                visited[n_idx] = true;
                if rgba_distance(pixel_rgba(rgba, n_idx), seed_color) <= threshold {
                    selected[n_idx] = true;
                    queue.push_back((nx, ny));
                }
            }
        }
    } else {
        for (idx, is_selected) in selected.iter_mut().enumerate() {
            if rgba_distance(pixel_rgba(rgba, idx), seed_color) <= threshold {
                *is_selected = true;
            }
        }
    }

    let selected_pixels = selected.iter().filter(|&&v| v).count();
    let out = apply_erase_mask(rgba, &selected, w, h, feather_px, anti_alias);
    Ok((out, selected_pixels))
}

pub fn color_key_erase_rgba(
    rgba: &[u8],
    width: u32,
    height: u32,
    target_rgb: [u8; 3],
    tolerance: u8,
    feather_px: f32,
) -> Result<(Vec<u8>, usize), String> {
    let pixel_count = validate_rgba_buffer(rgba, width, height)?;
    let threshold = (f32::from(tolerance) / 255.0) * MAX_RGB_DISTANCE;

    let mut selected = vec![false; pixel_count];
    for (idx, is_selected) in selected.iter_mut().enumerate() {
        let alpha = rgba[idx * 4 + 3];
        if alpha > 0 && rgb_distance(pixel_rgb(rgba, idx), target_rgb) <= threshold {
            *is_selected = true;
        }
    }

    let selected_pixels = selected.iter().filter(|&&v| v).count();
    let out = apply_erase_mask(rgba, &selected, width as usize, height as usize, feather_px, false);
    Ok((out, selected_pixels))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn magic_wand_clear(
    rgba_base64: String,
    width: u32,
    height: u32,
    start_x: u32,
    start_y: u32,
    tolerance: u8,
    contiguous: bool,
    feather_px: f32,
    anti_alias: bool,
) -> Result<BgRemovalResult, String> {
    let rgba = STANDARD
        .decode(rgba_base64.trim())
        .map_err(|e| format!("Failed to decode base64 RGBA input: {e}"))?;
    let (out, selected_pixels) = magic_wand_clear_rgba(
        &rgba,
        width,
        height,
        start_x,
        start_y,
        tolerance,
        contiguous,
        feather_px,
        anti_alias,
    )?;
    Ok(BgRemovalResult {
        rgba_base64: STANDARD.encode(out),
        width,
        height,
        selected_pixels,
    })
}

#[tauri::command]
pub fn color_key_erase(
    rgba_base64: String,
    width: u32,
    height: u32,
    target_rgb: [u8; 3],
    tolerance: u8,
    feather_px: f32,
) -> Result<BgRemovalResult, String> {
    let rgba = STANDARD
        .decode(rgba_base64.trim())
        .map_err(|e| format!("Failed to decode base64 RGBA input: {e}"))?;
    let (out, selected_pixels) =
        color_key_erase_rgba(&rgba, width, height, target_rgb, tolerance, feather_px)?;
    Ok(BgRemovalResult {
        rgba_base64: STANDARD.encode(out),
        width,
        height,
        selected_pixels,
    })
}

pub fn rmbg_model_path() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("noven")
        .join("models")
        .join(RMBG_MODEL_NAME)
}

#[tauri::command]
pub fn rmbg_model_status() -> RmbgModelStatus {
    let path = rmbg_model_path();
    let model_path = path.to_string_lossy().into_owned();

    if let Ok(meta) = std::fs::metadata(&path) {
        if meta.is_file() && meta.len() > 0 {
            return RmbgModelStatus {
                installed: true,
                model_name: RMBG_MODEL_NAME.to_string(),
                model_path,
                size_bytes: meta.len(),
                download_url: None,
            };
        }
    }

    RmbgModelStatus {
        installed: false,
        model_name: RMBG_MODEL_NAME.to_string(),
        model_path,
        size_bytes: RMBG_EXPECTED_SIZE_BYTES,
        download_url: Some(RMBG_DOWNLOAD_URL.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_image(width: u32, height: u32, fill: [u8; 4]) -> Vec<u8> {
        let mut buf = Vec::with_capacity((width * height * 4) as usize);
        for _ in 0..(width * height) {
            buf.extend_from_slice(&fill);
        }
        buf
    }

    fn set_pixel(buf: &mut [u8], width: u32, x: u32, y: u32, color: [u8; 4]) {
        let o = ((y * width + x) * 4) as usize;
        buf[o..o + 4].copy_from_slice(&color);
    }

    fn get_alpha(buf: &[u8], width: u32, x: u32, y: u32) -> u8 {
        buf[((y * width + x) * 4 + 3) as usize]
    }

    #[test]
    fn test_magic_wand_contiguous_vs_non_contiguous() {
        // 5x1: [white, black, white, black, white]
        let white = [255, 255, 255, 255];
        let black = [0, 0, 0, 255];
        let mut img = make_image(5, 1, white);
        set_pixel(&mut img, 5, 1, 0, black);
        set_pixel(&mut img, 5, 3, 0, black);

        let (contig_out, contig_count) =
            magic_wand_clear_rgba(&img, 5, 1, 0, 0, 0, true, 0.0, false).unwrap();
        assert_eq!(contig_count, 1);
        assert_eq!(get_alpha(&contig_out, 5, 0, 0), 0);
        assert_eq!(get_alpha(&contig_out, 5, 2, 0), 255);
        assert_eq!(get_alpha(&contig_out, 5, 4, 0), 255);

        let (global_out, global_count) =
            magic_wand_clear_rgba(&img, 5, 1, 0, 0, 0, false, 0.0, false).unwrap();
        assert_eq!(global_count, 3);
        assert_eq!(get_alpha(&global_out, 5, 0, 0), 0);
        assert_eq!(get_alpha(&global_out, 5, 1, 0), 255);
        assert_eq!(get_alpha(&global_out, 5, 2, 0), 0);
        assert_eq!(get_alpha(&global_out, 5, 3, 0), 255);
        assert_eq!(get_alpha(&global_out, 5, 4, 0), 0);
    }

    #[test]
    fn test_magic_wand_tolerance_zero_vs_high() {
        let mut img = make_image(3, 1, [200, 200, 200, 255]);
        set_pixel(&mut img, 3, 1, 0, [210, 200, 200, 255]);
        set_pixel(&mut img, 3, 2, 0, [20, 20, 20, 255]);

        let (_, exact_count) =
            magic_wand_clear_rgba(&img, 3, 1, 0, 0, 0, false, 0.0, false).unwrap();
        assert_eq!(exact_count, 1);

        let (_, med_count) =
            magic_wand_clear_rgba(&img, 3, 1, 0, 0, 10, false, 0.0, false).unwrap();
        assert_eq!(med_count, 2);

        let (all_out, all_count) =
            magic_wand_clear_rgba(&img, 3, 1, 0, 0, 255, false, 0.0, false).unwrap();
        assert_eq!(all_count, 3);
        assert_eq!(get_alpha(&all_out, 3, 2, 0), 0);
    }

    #[test]
    fn test_magic_wand_feather_softens_boundary_alpha() {
        // 11x11 white background with 5x5 opaque red square in center (3..=7, 3..=7).
        // With feather_px = 1.5 (radius = 2), far corner (0,0) and center (5,5) are unaffected.
        let white = [255, 255, 255, 255];
        let red = [220, 20, 20, 255];
        let mut img = make_image(11, 11, white);
        for y in 3..=7 {
            for x in 3..=7 {
                set_pixel(&mut img, 11, x, y, red);
            }
        }

        let (feathered, count) =
            magic_wand_clear_rgba(&img, 11, 11, 0, 0, 5, true, 1.5, false).unwrap();
        assert_eq!(count, 96); // 121 - 25
        // Far corner should be fully transparent
        assert_eq!(get_alpha(&feathered, 11, 0, 0), 0);
        // Center of foreground should stay opaque
        assert_eq!(get_alpha(&feathered, 11, 5, 5), 255);
        // Boundary pixels should be softened (0 < alpha < 255)
        let boundary_bg = get_alpha(&feathered, 11, 2, 5);
        let boundary_fg = get_alpha(&feathered, 11, 3, 5);
        assert!(boundary_bg > 0 && boundary_bg < 255);
        assert!(boundary_fg > 0 && boundary_fg < 255);
    }

    #[test]
    fn test_magic_wand_anti_alias_preserves_foreground() {
        let white = [255, 255, 255, 255];
        let blue = [0, 0, 255, 255];
        let mut img = make_image(5, 5, white);
        set_pixel(&mut img, 5, 2, 2, blue);

        let (out, count) =
            magic_wand_clear_rgba(&img, 5, 5, 0, 0, 0, true, 0.0, true).unwrap();
        assert_eq!(count, 24);
        assert_eq!(get_alpha(&out, 5, 2, 2), 255);
        // Selected pixel adjacent to foreground is softened by AA.
        let adj_alpha = get_alpha(&out, 5, 1, 2);
        assert!(adj_alpha > 0 && adj_alpha < 255);
    }

    #[test]
    fn test_color_key_erase_target_and_preserve_foreground() {
        let chroma = [0, 255, 0, 255];
        let fg = [180, 40, 200, 255];
        let mut img = make_image(4, 2, chroma);
        set_pixel(&mut img, 4, 1, 0, fg);
        set_pixel(&mut img, 4, 2, 1, fg);

        let (out, count) =
            color_key_erase_rgba(&img, 4, 2, [0, 255, 0], 10, 0.0).unwrap();
        assert_eq!(count, 6);
        assert_eq!(get_alpha(&out, 4, 0, 0), 0);
        assert_eq!(get_alpha(&out, 4, 1, 0), 255);
        assert_eq!(get_alpha(&out, 4, 2, 1), 255);
        assert_eq!(get_alpha(&out, 4, 3, 1), 0);
    }

    #[test]
    fn test_bounds_and_buffer_validation() {
        let img = make_image(2, 2, [10, 20, 30, 255]);
        assert!(magic_wand_clear_rgba(&img, 0, 2, 0, 0, 0, true, 0.0, false).is_err());
        assert!(magic_wand_clear_rgba(&img, 2, 2, 2, 0, 0, true, 0.0, false).is_err());
        assert!(magic_wand_clear_rgba(&img, 2, 2, 0, 2, 0, true, 0.0, false).is_err());
        assert!(magic_wand_clear_rgba(&img[..8], 2, 2, 0, 0, 0, true, 0.0, false).is_err());
        assert!(color_key_erase_rgba(&img[..4], 2, 2, [0, 0, 0], 0, 0.0).is_err());
        assert!(color_key_erase_rgba(&img, 2, 0, [0, 0, 0], 0, 0.0).is_err());
    }

    #[test]
    fn test_rmbg_model_status_defaults() {
        let status = rmbg_model_status();
        assert_eq!(status.model_name, RMBG_MODEL_NAME);
        assert!(status.model_path.contains(RMBG_MODEL_NAME));
        if !status.installed {
            assert_eq!(status.size_bytes, RMBG_EXPECTED_SIZE_BYTES);
            assert!(status.download_url.is_some());
        }
    }
}
