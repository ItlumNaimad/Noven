use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::codecs::ico::IcoEncoder;
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::codecs::webp::WebPEncoder;
use image::imageops::FilterType;
use image::{ExtendedColorType, ImageEncoder, ImageFormat, ImageReader, RgbaImage};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DecodedImagePayload {
    pub width: u32,
    pub height: u32,
    pub rgba_base64: String,
    pub format: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrimBounds {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
    pub is_empty: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TransformedImagePayload {
    pub width: u32,
    pub height: u32,
    pub rgba_base64: String,
}

fn validate_rgba_buffer(rgba: &[u8], width: u32, height: u32) -> Result<(), String> {
    if width == 0 || height == 0 {
        return Err("Image dimensions must be greater than zero".to_string());
    }
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|px| px.checked_mul(4))
        .ok_or_else(|| "Image dimensions overflow buffer size".to_string())?;
    if rgba.len() != expected {
        return Err(format!(
            "Invalid RGBA buffer length: expected {expected} bytes for {width}x{height}, got {}",
            rgba.len()
        ));
    }
    Ok(())
}

fn format_name_from_image_format(fmt: ImageFormat) -> Result<&'static str, String> {
    match fmt {
        ImageFormat::Png => Ok("png"),
        ImageFormat::WebP => Ok("webp"),
        ImageFormat::Jpeg => Ok("jpg"),
        ImageFormat::Ico => Ok("ico"),
        ImageFormat::Bmp => Ok("bmp"),
        other => Err(format!("Unsupported image format: {other:?}")),
    }
}

fn format_from_extension(path: &Path) -> Option<ImageFormat> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some(ImageFormat::Png),
        "webp" => Some(ImageFormat::WebP),
        "jpg" | "jpeg" => Some(ImageFormat::Jpeg),
        "ico" => Some(ImageFormat::Ico),
        "bmp" => Some(ImageFormat::Bmp),
        _ => None,
    }
}

fn rgba_to_rgb_on_white(rgba: &[u8]) -> Vec<u8> {
    let mut rgb = Vec::with_capacity((rgba.len() / 4) * 3);
    for px in rgba.chunks_exact(4) {
        let a = u16::from(px[3]);
        let inv = 255 - a;
        rgb.push(((u16::from(px[0]) * a + 255 * inv) / 255) as u8);
        rgb.push(((u16::from(px[1]) * a + 255 * inv) / 255) as u8);
        rgb.push(((u16::from(px[2]) * a + 255 * inv) / 255) as u8);
    }
    rgb
}

fn crop_rgba(rgba: &[u8], width: u32, height: u32, bounds: &TrimBounds) -> Result<Vec<u8>, String> {
    validate_rgba_buffer(rgba, width, height)?;
    if bounds.is_empty || bounds.width == 0 || bounds.height == 0 {
        return Err("Cannot crop to empty bounds".to_string());
    }
    let end_x = bounds
        .x
        .checked_add(bounds.width)
        .ok_or_else(|| "Crop X bounds overflow".to_string())?;
    let end_y = bounds
        .y
        .checked_add(bounds.height)
        .ok_or_else(|| "Crop Y bounds overflow".to_string())?;
    if end_x > width || end_y > height {
        return Err("Crop bounds exceed image dimensions".to_string());
    }

    let src_stride = (width as usize) * 4;
    let dst_stride = (bounds.width as usize) * 4;
    let mut out = vec![0u8; dst_stride * (bounds.height as usize)];

    for row in 0..(bounds.height as usize) {
        let src_row = (bounds.y as usize) + row;
        let src_start = src_row * src_stride + (bounds.x as usize) * 4;
        let dst_start = row * dst_stride;
        out[dst_start..dst_start + dst_stride]
            .copy_from_slice(&rgba[src_start..src_start + dst_stride]);
    }
    Ok(out)
}

fn fit_within_256(width: u32, height: u32) -> (u32, u32) {
    if width <= 256 && height <= 256 {
        return (width, height);
    }
    let max_dim = width.max(height) as f64;
    let scale = 256.0 / max_dim;
    let new_w = ((width as f64) * scale).round().clamp(1.0, 256.0) as u32;
    let new_h = ((height as f64) * scale).round().clamp(1.0, 256.0) as u32;
    (new_w, new_h)
}

fn resolve_target_dimensions(
    cur_w: u32,
    cur_h: u32,
    target_width: Option<u32>,
    target_height: Option<u32>,
) -> Result<(u32, u32), String> {
    match (target_width, target_height) {
        (Some(w), Some(h)) => {
            if w == 0 || h == 0 {
                return Err("Target dimensions must be greater than zero".to_string());
            }
            Ok((w, h))
        }
        (Some(w), None) => {
            if w == 0 {
                return Err("Target width must be greater than zero".to_string());
            }
            let h = (((cur_h as f64) * (w as f64)) / (cur_w as f64))
                .round()
                .max(1.0) as u32;
            Ok((w, h))
        }
        (None, Some(h)) => {
            if h == 0 {
                return Err("Target height must be greater than zero".to_string());
            }
            let w = (((cur_w as f64) * (h as f64)) / (cur_h as f64))
                .round()
                .max(1.0) as u32;
            Ok((w, h))
        }
        (None, None) => Ok((cur_w, cur_h)),
    }
}

fn ensure_parent_dir(path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create parent directory: {e}"))?;
    }
    Ok(())
}

/// Decodes a supported raster image (PNG, WebP, JPG/JPEG, ICO, BMP) from disk into base64 RGBA.
#[tauri::command]
pub fn open_image_file(path: String) -> Result<DecodedImagePayload, String> {
    let file_path = Path::new(&path);
    let mut guessed_reader = ImageReader::open(file_path)
        .map_err(|e| format!("Failed to open image '{path}': {e}"))?
        .with_guessed_format()
        .map_err(|e| format!("Failed to detect format for '{path}': {e}"))?;

    let detected_fmt = match guessed_reader.format() {
        Some(fmt) => fmt,
        None => {
            let ext_fmt = format_from_extension(file_path)
                .ok_or_else(|| format!("Unsupported or unrecognized image format for '{path}'"))?;
            guessed_reader.set_format(ext_fmt);
            ext_fmt
        }
    };

    let format_name = format_name_from_image_format(detected_fmt)?;

    let dynamic = guessed_reader
        .decode()
        .map_err(|e| format!("Failed to decode image '{path}': {e}"))?;
    let rgba = dynamic.to_rgba8();
    let (width, height) = rgba.dimensions();
    let rgba_base64 = STANDARD.encode(rgba.as_raw());

    Ok(DecodedImagePayload {
        width,
        height,
        rgba_base64,
        format: format_name.to_string(),
    })
}

/// Encodes a raw RGBA8 buffer into PNG, lossless WebP, JPEG, or ICO bytes.
/// ICO images larger than 256px on either side are scaled down cleanly with Lanczos3.
pub fn encode_rgba_to_format(
    rgba: &[u8],
    width: u32,
    height: u32,
    format: &str,
    quality: Option<u8>,
) -> Result<Vec<u8>, String> {
    validate_rgba_buffer(rgba, width, height)?;

    let normalized = format.trim().to_ascii_lowercase();
    let mut out = Vec::new();

    match normalized.as_str() {
        "png" => {
            PngEncoder::new(&mut out)
                .write_image(rgba, width, height, ExtendedColorType::Rgba8)
                .map_err(|e| format!("Failed to encode PNG: {e}"))?;
        }
        "webp" => {
            WebPEncoder::new_lossless(&mut out)
                .write_image(rgba, width, height, ExtendedColorType::Rgba8)
                .map_err(|e| format!("Failed to encode WebP: {e}"))?;
        }
        "jpg" | "jpeg" => {
            let rgb = rgba_to_rgb_on_white(rgba);
            let q = quality.unwrap_or(90).clamp(1, 100);
            JpegEncoder::new_with_quality(&mut out, q)
                .write_image(&rgb, width, height, ExtendedColorType::Rgb8)
                .map_err(|e| format!("Failed to encode JPEG: {e}"))?;
        }
        "ico" => {
            let (ico_w, ico_h) = fit_within_256(width, height);
            let ico_rgba = if ico_w != width || ico_h != height {
                resize_rgba(rgba, width, height, ico_w, ico_h, "lanczos")?
            } else {
                rgba.to_vec()
            };
            IcoEncoder::new(&mut out)
                .write_image(&ico_rgba, ico_w, ico_h, ExtendedColorType::Rgba8)
                .map_err(|e| format!("Failed to encode ICO: {e}"))?;
        }
        other => {
            return Err(format!("Unsupported export format: '{other}'"));
        }
    }

    Ok(out)
}

/// Optional trim, optional resize, format encode, and write to disk. Returns bytes written.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn export_image_file(
    path: String,
    rgba_base64: String,
    width: u32,
    height: u32,
    format: String,
    trim: bool,
    target_width: Option<u32>,
    target_height: Option<u32>,
    resampling: Option<String>,
    quality: Option<u8>,
) -> Result<u64, String> {
    let mut buffer = STANDARD
        .decode(rgba_base64.trim())
        .map_err(|e| format!("Invalid base64 RGBA payload: {e}"))?;
    validate_rgba_buffer(&buffer, width, height)?;

    let mut cur_w = width;
    let mut cur_h = height;

    if trim {
        let bounds = trim_transparent_bounds(&buffer, cur_w, cur_h);
        if bounds.is_empty {
            return Err("Cannot trim a completely transparent image".to_string());
        }
        if bounds.x != 0 || bounds.y != 0 || bounds.width != cur_w || bounds.height != cur_h {
            buffer = crop_rgba(&buffer, cur_w, cur_h, &bounds)?;
            cur_w = bounds.width;
            cur_h = bounds.height;
        }
    }

    let (dst_w, dst_h) = resolve_target_dimensions(cur_w, cur_h, target_width, target_height)?;
    if dst_w != cur_w || dst_h != cur_h {
        let mode = resampling.as_deref().unwrap_or("lanczos");
        buffer = resize_rgba(&buffer, cur_w, cur_h, dst_w, dst_h, mode)?;
        cur_w = dst_w;
        cur_h = dst_h;
    }

    let encoded = encode_rgba_to_format(&buffer, cur_w, cur_h, &format, quality)?;
    let out_path = Path::new(&path);
    ensure_parent_dir(out_path)?;
    fs::write(out_path, &encoded).map_err(|e| format!("Failed to write image '{path}': {e}"))?;

    Ok(encoded.len() as u64)
}

/// Computes the tight bounding box of non-transparent pixels (`alpha > 0`).
pub fn trim_transparent_bounds(rgba: &[u8], width: u32, height: u32) -> TrimBounds {
    let empty = TrimBounds {
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        is_empty: true,
    };

    if width == 0 || height == 0 {
        return empty;
    }
    let Some(expected) = (width as usize)
        .checked_mul(height as usize)
        .and_then(|px| px.checked_mul(4))
    else {
        return empty;
    };
    if rgba.len() != expected {
        return empty;
    }

    let mut min_x = width;
    let mut min_y = height;
    let mut max_x = 0u32;
    let mut max_y = 0u32;
    let mut found = false;

    for (idx, px) in rgba.chunks_exact(4).enumerate() {
        if px[3] > 0 {
            let x = (idx as u32) % width;
            let y = (idx as u32) / width;
            min_x = min_x.min(x);
            max_x = max_x.max(x);
            min_y = min_y.min(y);
            max_y = max_y.max(y);
            found = true;
        }
    }

    if !found {
        return empty;
    }

    TrimBounds {
        x: min_x,
        y: min_y,
        width: max_x - min_x + 1,
        height: max_y - min_y + 1,
        is_empty: false,
    }
}

/// Resizes an RGBA8 buffer using `"nearest"` (`FilterType::Nearest`) or `FilterType::Lanczos3`.
pub fn resize_rgba(
    rgba: &[u8],
    width: u32,
    height: u32,
    new_w: u32,
    new_h: u32,
    resampling: &str,
) -> Result<Vec<u8>, String> {
    validate_rgba_buffer(rgba, width, height)?;
    if new_w == 0 || new_h == 0 {
        return Err("New image dimensions must be greater than zero".to_string());
    }

    let src = RgbaImage::from_raw(width, height, rgba.to_vec())
        .ok_or_else(|| "Failed to construct RGBA image buffer".to_string())?;

    let filter = if resampling.trim().eq_ignore_ascii_case("nearest") {
        FilterType::Nearest
    } else {
        FilterType::Lanczos3
    };

    Ok(image::imageops::resize(&src, new_w, new_h, filter).into_raw())
}

/// Rotates an RGBA8 image 90 degrees clockwise, returning `(bytes, new_width, new_height)`.
pub fn rotate_90_cw(rgba: &[u8], width: u32, height: u32) -> Result<(Vec<u8>, u32, u32), String> {
    validate_rgba_buffer(rgba, width, height)?;
    let new_w = height;
    let new_h = width;
    let mut out = vec![0u8; rgba.len()];
    let w = width as usize;
    let h = height as usize;

    for y in 0..h {
        for x in 0..w {
            let src = (y * w + x) * 4;
            let dst_x = h - 1 - y;
            let dst_y = x;
            let dst = (dst_y * h + dst_x) * 4;
            out[dst..dst + 4].copy_from_slice(&rgba[src..src + 4]);
        }
    }

    Ok((out, new_w, new_h))
}

/// Rotates an RGBA8 image 180 degrees.
pub fn rotate_180(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    validate_rgba_buffer(rgba, width, height)?;
    let mut out = vec![0u8; rgba.len()];
    let pixel_count = rgba.len() / 4;

    for i in 0..pixel_count {
        let src = i * 4;
        let dst = (pixel_count - 1 - i) * 4;
        out[dst..dst + 4].copy_from_slice(&rgba[src..src + 4]);
    }

    Ok(out)
}

/// Flips an RGBA8 image horizontally (left-to-right).
pub fn flip_horizontal(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    validate_rgba_buffer(rgba, width, height)?;
    let mut out = vec![0u8; rgba.len()];
    let w = width as usize;
    let h = height as usize;

    for y in 0..h {
        for x in 0..w {
            let src = (y * w + x) * 4;
            let dst = (y * w + (w - 1 - x)) * 4;
            out[dst..dst + 4].copy_from_slice(&rgba[src..src + 4]);
        }
    }

    Ok(out)
}

/// Flips an RGBA8 image vertically (top-to-bottom).
pub fn flip_vertical(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    validate_rgba_buffer(rgba, width, height)?;
    let mut out = vec![0u8; rgba.len()];
    let row_bytes = (width as usize) * 4;
    let h = height as usize;

    for y in 0..h {
        let src = y * row_bytes;
        let dst = (h - 1 - y) * row_bytes;
        out[dst..dst + row_bytes].copy_from_slice(&rgba[src..src + row_bytes]);
    }

    Ok(out)
}

/// Applies a geometric transform (`rotate_90_cw`, `rotate_180`, `flip_horizontal`, `flip_vertical`).
#[tauri::command]
pub fn transform_rgba_command(
    rgba_base64: String,
    width: u32,
    height: u32,
    op: String,
) -> Result<TransformedImagePayload, String> {
    let rgba = STANDARD
        .decode(rgba_base64.trim())
        .map_err(|e| format!("Invalid base64 RGBA payload: {e}"))?;

    let (out, new_w, new_h) = match op.trim().to_ascii_lowercase().as_str() {
        "rotate_90_cw" => rotate_90_cw(&rgba, width, height)?,
        "rotate_180" => (rotate_180(&rgba, width, height)?, width, height),
        "flip_horizontal" => (flip_horizontal(&rgba, width, height)?, width, height),
        "flip_vertical" => (flip_vertical(&rgba, width, height)?, width, height),
        other => {
            return Err(format!(
                "Unsupported transform operation '{other}'; expected rotate_90_cw, rotate_180, flip_horizontal, or flip_vertical"
            ));
        }
    };

    Ok(TransformedImagePayload {
        width: new_w,
        height: new_h,
        rgba_base64: STANDARD.encode(&out),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use uuid::Uuid;

    fn temp_path(ext: &str) -> PathBuf {
        std::env::temp_dir().join(format!("noven_photo_test_{}.{ext}", Uuid::new_v4()))
    }

    fn px_at(buf: &[u8], width: u32, x: u32, y: u32) -> [u8; 4] {
        let idx = ((y * width + x) * 4) as usize;
        [buf[idx], buf[idx + 1], buf[idx + 2], buf[idx + 3]]
    }

    fn sample_2x3() -> Vec<u8> {
        // Row 0: (10,0,0,255), (20,0,0,255)
        // Row 1: (30,0,0,255), (40,0,0,255)
        // Row 2: (50,0,0,255), (60,0,0,255)
        vec![
            10, 0, 0, 255, 20, 0, 0, 255, //
            30, 0, 0, 255, 40, 0, 0, 255, //
            50, 0, 0, 255, 60, 0, 0, 255,
        ]
    }

    #[test]
    fn test_validate_buffer_length_error() {
        let err = encode_rgba_to_format(&[0u8; 10], 2, 2, "png", None).unwrap_err();
        assert!(err.contains("Invalid RGBA buffer length"));

        let err_zero = encode_rgba_to_format(&[], 0, 2, "png", None).unwrap_err();
        assert!(err_zero.contains("greater than zero"));
    }

    #[test]
    fn test_trim_transparent_bounds() {
        // 4x4 all transparent
        let empty_buf = vec![0u8; 4 * 4 * 4];
        let b = trim_transparent_bounds(&empty_buf, 4, 4);
        assert!(b.is_empty);
        assert_eq!(b.width, 0);
        assert_eq!(b.height, 0);

        // Non-transparent pixels at (1,1) and (2,3)
        let mut buf = vec![0u8; 4 * 4 * 4];
        buf[(4 + 1) * 4 + 3] = 255;
        buf[(3 * 4 + 2) * 4 + 3] = 12;
        let b = trim_transparent_bounds(&buf, 4, 4);
        assert_eq!(
            b,
            TrimBounds {
                x: 1,
                y: 1,
                width: 2,
                height: 3,
                is_empty: false,
            }
        );

        // Mismatched buffer length does not panic
        let bad = trim_transparent_bounds(&[255u8; 5], 4, 4);
        assert!(bad.is_empty);
    }

    #[test]
    fn test_resize_nearest_vs_lanczos() {
        // 2x1 black & white -> 4x1
        let src = vec![0, 0, 0, 255, 255, 255, 255, 255];

        let nearest = resize_rgba(&src, 2, 1, 4, 1, "nearest").unwrap();
        assert_eq!(nearest.len(), 4 * 4);
        // Nearest preserves sharp binary values
        assert_eq!(px_at(&nearest, 4, 0, 0), [0, 0, 0, 255]);
        assert_eq!(px_at(&nearest, 4, 1, 0), [0, 0, 0, 255]);
        assert_eq!(px_at(&nearest, 4, 2, 0), [255, 255, 255, 255]);
        assert_eq!(px_at(&nearest, 4, 3, 0), [255, 255, 255, 255]);

        let lanczos = resize_rgba(&src, 2, 1, 4, 1, "lanczos").unwrap();
        assert_eq!(lanczos.len(), 4 * 4);
        // Lanczos produces intermediate smoothed transition pixels
        let p1 = px_at(&lanczos, 4, 1, 0);
        let p2 = px_at(&lanczos, 4, 2, 0);
        assert!(p1[0] > 0 && p1[0] < 255);
        assert!(p2[0] > 0 && p2[0] < 255);
        assert_ne!(nearest, lanczos);
    }

    #[test]
    fn test_rotate_and_flip_operations() {
        let src = sample_2x3();

        let (r90, w90, h90) = rotate_90_cw(&src, 2, 3).unwrap();
        assert_eq!((w90, h90), (3, 2));
        // Top row becomes [50, 30, 10], bottom row becomes [60, 40, 20]
        assert_eq!(px_at(&r90, 3, 0, 0)[0], 50);
        assert_eq!(px_at(&r90, 3, 1, 0)[0], 30);
        assert_eq!(px_at(&r90, 3, 2, 0)[0], 10);
        assert_eq!(px_at(&r90, 3, 0, 1)[0], 60);
        assert_eq!(px_at(&r90, 3, 1, 1)[0], 40);
        assert_eq!(px_at(&r90, 3, 2, 1)[0], 20);

        let r180 = rotate_180(&src, 2, 3).unwrap();
        assert_eq!(px_at(&r180, 2, 0, 0)[0], 60);
        assert_eq!(px_at(&r180, 2, 1, 2)[0], 10);

        let fh = flip_horizontal(&src, 2, 3).unwrap();
        assert_eq!(px_at(&fh, 2, 0, 0)[0], 20);
        assert_eq!(px_at(&fh, 2, 1, 0)[0], 10);
        assert_eq!(px_at(&fh, 2, 0, 2)[0], 60);

        let fv = flip_vertical(&src, 2, 3).unwrap();
        assert_eq!(px_at(&fv, 2, 0, 0)[0], 50);
        assert_eq!(px_at(&fv, 2, 1, 0)[0], 60);
        assert_eq!(px_at(&fv, 2, 0, 2)[0], 10);

        let cmd = transform_rgba_command(STANDARD.encode(&src), 2, 3, "rotate_90_cw".to_string())
            .unwrap();
        assert_eq!((cmd.width, cmd.height), (3, 2));
        assert_eq!(STANDARD.decode(&cmd.rgba_base64).unwrap(), r90);

        let err = transform_rgba_command(STANDARD.encode(&src), 2, 3, "skew".to_string());
        assert!(err.is_err());
    }

    #[test]
    fn test_encode_png_webp_jpg_ico() {
        let mut img = vec![0u8; 8 * 8 * 4];
        for px in img.chunks_exact_mut(4) {
            px.copy_from_slice(&[34, 139, 230, 255]);
        }

        let png = encode_rgba_to_format(&img, 8, 8, "png", None).unwrap();
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");

        let webp = encode_rgba_to_format(&img, 8, 8, "webp", None).unwrap();
        assert_eq!(&webp[..4], b"RIFF");
        assert_eq!(&webp[8..12], b"WEBP");

        let jpg = encode_rgba_to_format(&img, 8, 8, "jpg", Some(85)).unwrap();
        assert_eq!(&jpg[..2], &[0xFF, 0xD8]);

        let ico = encode_rgba_to_format(&img, 8, 8, "ico", None).unwrap();
        assert_eq!(&ico[..4], &[0x00, 0x00, 0x01, 0x00]);

        // Oversized ICO should scale down cleanly to <= 256
        let big = vec![128u8; 300 * 150 * 4];
        let big_ico = encode_rgba_to_format(&big, 300, 150, "ico", None).unwrap();
        let decoded = image::load_from_memory_with_format(&big_ico, ImageFormat::Ico).unwrap();
        assert!(decoded.width() <= 256 && decoded.height() <= 256);
    }

    #[test]
    fn test_export_and_open_roundtrip() {
        let path = temp_path("png");
        let path_str = path.to_string_lossy().to_string();

        // 4x4 with transparent border around a 2x2 opaque center
        let mut buf = vec![0u8; 4 * 4 * 4];
        for y in 1..3 {
            for x in 1..3 {
                let idx = (y * 4 + x) * 4;
                buf[idx..idx + 4].copy_from_slice(&[200, 100, 50, 255]);
            }
        }

        let written = export_image_file(
            path_str.clone(),
            STANDARD.encode(&buf),
            4,
            4,
            "png".to_string(),
            true,
            Some(6),
            Some(6),
            Some("nearest".to_string()),
            None,
        )
        .unwrap();
        assert!(written > 0);

        let opened = open_image_file(path_str).unwrap();
        assert_eq!(opened.format, "png");
        assert_eq!((opened.width, opened.height), (6, 6));
        let raw = STANDARD.decode(&opened.rgba_base64).unwrap();
        assert_eq!(px_at(&raw, 6, 0, 0), [200, 100, 50, 255]);

        let _ = fs::remove_file(&path);
    }
}
