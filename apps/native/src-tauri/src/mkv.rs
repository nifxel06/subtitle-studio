use flate2::read::ZlibDecoder;
use matroska_demuxer::{
    ContentCompAlgo, ContentEncoding, ContentEncodingValue, Frame, MatroskaFile, TrackType,
};
use serde::Serialize;
use std::cmp::Reverse;
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::PathBuf;
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

const IO_BUFFER_CAPACITY: usize = 256 * 1024;
const DEFAULT_FALLBACK_DURATION_MS: u64 = 3_000;
const MAX_NEXT_CUE_GAP_DURATION_MS: u64 = 4_000;
const EBML_MAGIC_HEADER: [u8; 4] = [0x1A, 0x45, 0xDF, 0xA3];

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MkvSubtitleTrack {
    pub track_number: u64,
    pub codec_id: String,
    pub format: String,
    pub extractable: bool,
    pub unsupported_reason: Option<String>,
    pub language: Option<String>,
    pub name: Option<String>,
    pub is_default: bool,
    pub is_forced: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MkvExtractedSubtitle {
    pub track_number: u64,
    pub codec_id: String,
    pub format: String,
    pub suggested_filename: String,
    pub cue_count: usize,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum EncodingOp {
    Zlib,
    HeaderStrip(Vec<u8>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct RawCue {
    original_index: usize,
    start_ms: u64,
    duration_ms: Option<u64>,
    text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ResolvedCue {
    start_ms: u64,
    end_ms: u64,
    text: String,
}

pub fn classify_subtitle_codec(codec_id: &str) -> (&'static str, bool, Option<String>) {
    match codec_id.trim().to_ascii_uppercase().as_str() {
        "S_TEXT/UTF8" | "S_TEXT/ASCII" => ("srt", true, None),
        "S_TEXT/ASS" => ("ass", true, None),
        "S_TEXT/SSA" => ("ssa", true, None),
        "S_TEXT/WEBVTT" => ("vtt", true, None),
        "S_HDMV/PGS" | "S_VOBSUB" | "S_DVBSUB" | "S_HDMV/TEXTST" => (
            "bitmap",
            false,
            Some(
                "Bitmap subtitle track (PGS/VobSub) requires OCR and cannot be extracted as text."
                    .to_string(),
            ),
        ),
        _ => (
            "unsupported",
            false,
            Some(format!(
                "Unsupported subtitle codec '{}' cannot be extracted as text.",
                codec_id.trim()
            )),
        ),
    }
}

fn is_disallowed_remote_scheme(source: &str) -> bool {
    let lower = source.trim().to_ascii_lowercase();
    lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("rtsp://")
        || lower.starts_with("rtmp://")
        || lower.starts_with("hls://")
        || lower.starts_with("mms://")
        || lower.starts_with("ftp://")
        || lower.starts_with("blob:")
}

fn percent_decode_utf8(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_value(bytes[i + 1]), hex_value(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

pub fn resolve_local_source_path(source: &str) -> Result<PathBuf, String> {
    let trimmed = source.trim();
    if trimmed.is_empty() {
        return Err("Video source path is empty.".to_string());
    }
    if is_disallowed_remote_scheme(trimmed) {
        return Err(
            "Embedded MKV track extraction is only supported for local video files.".to_string(),
        );
    }

    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("file://") {
        let after_scheme = &trimmed[7..];
        let without_query = after_scheme
            .split(['?', '#'])
            .next()
            .unwrap_or(after_scheme);

        let raw_path = if let Some(rest) = without_query.strip_prefix('/') {
            // Standard file:///path or file:///C:/path
            format!("/{rest}")
        } else if let Some(slash_idx) = without_query.find('/') {
            let host = &without_query[..slash_idx];
            let rest = &without_query[slash_idx..];
            if host.eq_ignore_ascii_case("localhost") {
                rest.to_string()
            } else {
                // UNC path file://server/share/path -> //server/share/path
                format!("//{host}{rest}")
            }
        } else {
            return Err("Invalid file:// URI for local MKV source.".to_string());
        };

        let decoded = percent_decode_utf8(&raw_path);
        // Strip leading slash before Windows drive letters like "/C:/Videos/ep1.mkv"
        let bytes = decoded.as_bytes();
        let normalized = if bytes.len() >= 3
            && bytes[0] == b'/'
            && bytes[1].is_ascii_alphabetic()
            && bytes[2] == b':'
        {
            &decoded[1..]
        } else {
            decoded.as_str()
        };

        if normalized.is_empty() {
            return Err("Invalid empty path in file:// URI.".to_string());
        }
        return Ok(PathBuf::from(normalized));
    }

    Ok(PathBuf::from(trimmed))
}

fn open_mkv_reader(app: &tauri::AppHandle, source: &str) -> Result<BufReader<File>, String> {
    let trimmed = source.trim();
    if trimmed.is_empty() {
        return Err("Video source path is empty.".to_string());
    }
    if is_disallowed_remote_scheme(trimmed) {
        return Err(
            "Embedded MKV track extraction is only supported for local video files.".to_string(),
        );
    }

    if trimmed.to_ascii_lowercase().starts_with("content://") {
        let url = tauri::Url::parse(trimmed)
            .map_err(|err| format!("Invalid Android content URI: {err}"))?;
        let mut opts = OpenOptions::new();
        opts.read(true);
        let file = app
            .fs()
            .open(FilePath::Url(url), opts)
            .map_err(|err| format!("Failed to open Android content URI for MKV reading: {err}"))?;
        return Ok(BufReader::with_capacity(IO_BUFFER_CAPACITY, file));
    }

    let path = resolve_local_source_path(trimmed)?;
    let file = File::open(&path).map_err(|err| {
        format!(
            "Failed to open local video file '{}': {err}",
            path.display()
        )
    })?;
    Ok(BufReader::with_capacity(IO_BUFFER_CAPACITY, file))
}

fn build_encoding_ops(
    encodings: Option<&[ContentEncoding]>,
    scope_mask: u64,
) -> Result<Vec<EncodingOp>, String> {
    let Some(list) = encodings else {
        return Ok(Vec::new());
    };

    let mut matched: Vec<&ContentEncoding> = list
        .iter()
        .filter(|enc| (enc.scope() & scope_mask) != 0)
        .collect();

    // Matroska applies ContentEncodingOrder ascending during muxing;
    // reverse the order during demuxing/decoding.
    matched.sort_by_key(|enc| Reverse(enc.order()));

    let mut ops = Vec::with_capacity(matched.len());
    for enc in matched {
        match enc.encoding() {
            ContentEncodingValue::Compression(comp) => match comp.algo() {
                ContentCompAlgo::Zlib => ops.push(EncodingOp::Zlib),
                ContentCompAlgo::Stripping => {
                    let prefix = comp.settings().unwrap_or(&[]).to_vec();
                    ops.push(EncodingOp::HeaderStrip(prefix));
                }
                ContentCompAlgo::Bzlib => {
                    return Err(
                        "MKV subtitle track uses unsupported bzip2 compression.".to_string()
                    );
                }
                ContentCompAlgo::Lzo1x => {
                    return Err(
                        "MKV subtitle track uses unsupported LZO1X compression.".to_string()
                    );
                }
                ContentCompAlgo::Unknown => {
                    return Err(
                        "MKV subtitle track uses an unknown compression algorithm.".to_string()
                    );
                }
            },
            ContentEncodingValue::Encryption(_) => {
                return Err(
                    "Encrypted MKV subtitle tracks are not supported for extraction.".to_string(),
                );
            }
            ContentEncodingValue::Unknown => {
                return Err("MKV subtitle track uses an unsupported content encoding.".to_string());
            }
        }
    }

    Ok(ops)
}

fn apply_encoding_ops(raw: &[u8], ops: &[EncodingOp]) -> Result<Vec<u8>, String> {
    if ops.is_empty() {
        return Ok(raw.to_vec());
    }

    let mut current = raw.to_vec();
    for op in ops {
        match op {
            EncodingOp::Zlib => {
                let mut decoder = ZlibDecoder::new(current.as_slice());
                let mut decompressed = Vec::new();
                decoder.read_to_end(&mut decompressed).map_err(|err| {
                    format!("Failed to decompress zlib MKV subtitle payload: {err}")
                })?;
                current = decompressed;
            }
            EncodingOp::HeaderStrip(prefix) => {
                let mut restored = Vec::with_capacity(prefix.len() + current.len());
                restored.extend_from_slice(prefix);
                restored.extend_from_slice(&current);
                current = restored;
            }
        }
    }
    Ok(current)
}

pub fn scale_ticks_to_ms(ticks: u64, timestamp_scale_ns: u64) -> u64 {
    ((u128::from(ticks) * u128::from(timestamp_scale_ns)) / 1_000_000u128) as u64
}

pub fn format_srt_timestamp(ms: u64) -> String {
    let hours = ms / 3_600_000;
    let minutes = (ms % 3_600_000) / 60_000;
    let seconds = (ms % 60_000) / 1_000;
    let millis = ms % 1_000;
    format!("{hours:02}:{minutes:02}:{seconds:02},{millis:03}")
}

pub fn format_vtt_timestamp(ms: u64) -> String {
    let hours = ms / 3_600_000;
    let minutes = (ms % 3_600_000) / 60_000;
    let seconds = (ms % 60_000) / 1_000;
    let millis = ms % 1_000;
    format!("{hours:02}:{minutes:02}:{seconds:02}.{millis:03}")
}

pub fn format_ass_timestamp(ms: u64) -> String {
    let hours = ms / 3_600_000;
    let minutes = (ms % 3_600_000) / 60_000;
    let seconds = (ms % 60_000) / 1_000;
    let centiseconds = (ms % 1_000) / 10;
    format!("{hours}:{minutes:02}:{seconds:02}.{centiseconds:02}")
}

fn resolve_cues(mut raw_cues: Vec<RawCue>) -> Vec<ResolvedCue> {
    raw_cues.sort_by_key(|cue| (cue.start_ms, cue.original_index));

    let mut resolved = Vec::with_capacity(raw_cues.len());
    for i in 0..raw_cues.len() {
        let cue = &raw_cues[i];
        let end_ms = match cue.duration_ms {
            Some(duration) if duration > 0 => cue.start_ms.saturating_add(duration),
            _ => {
                if let Some(next) = raw_cues.get(i + 1) {
                    if next.start_ms > cue.start_ms {
                        next.start_ms
                            .min(cue.start_ms.saturating_add(MAX_NEXT_CUE_GAP_DURATION_MS))
                    } else {
                        cue.start_ms.saturating_add(DEFAULT_FALLBACK_DURATION_MS)
                    }
                } else {
                    cue.start_ms.saturating_add(DEFAULT_FALLBACK_DURATION_MS)
                }
            }
        };

        resolved.push(ResolvedCue {
            start_ms: cue.start_ms,
            end_ms: end_ms.max(cue.start_ms.saturating_add(1)),
            text: cue.text.clone(),
        });
    }
    resolved
}

fn normalize_text_newlines(text: &str) -> String {
    text.trim_end_matches('\0')
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .trim_end()
        .to_string()
}

fn build_srt_document(cues: &[ResolvedCue]) -> String {
    let mut out = String::new();
    for (idx, cue) in cues.iter().enumerate() {
        let index = idx + 1;
        let start = format_srt_timestamp(cue.start_ms);
        let end = format_srt_timestamp(cue.end_ms);
        let body = normalize_text_newlines(&cue.text);
        out.push_str(&format!("{index}\n{start} --> {end}\n{body}\n\n"));
    }
    out
}

fn build_vtt_document(cues: &[ResolvedCue]) -> String {
    let mut out = String::from("WEBVTT\n\n");
    for cue in cues {
        let start = format_vtt_timestamp(cue.start_ms);
        let end = format_vtt_timestamp(cue.end_ms);
        let body = normalize_text_newlines(&cue.text);
        out.push_str(&format!("{start} --> {end}\n{body}\n\n"));
    }
    out
}

const DEFAULT_ASS_HEADER: &str = "\
[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,54,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,2,1,2,20,20,24,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
";

const DEFAULT_ASS_EVENTS_FORMAT: &str =
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text";

fn build_ass_header(codec_private: Option<&[u8]>) -> String {
    let Some(bytes) = codec_private else {
        return DEFAULT_ASS_HEADER.to_string();
    };
    let decoded = String::from_utf8_lossy(bytes);
    let cleaned = decoded
        .trim_start_matches('\u{feff}')
        .trim_end_matches('\0')
        .replace("\r\n", "\n")
        .replace('\r', "\n");

    if cleaned.trim().is_empty() {
        return DEFAULT_ASS_HEADER.to_string();
    }

    let mut header = cleaned.trim_end().to_string();
    header.push('\n');

    let mut in_events = false;
    let mut has_events_section = false;
    let mut has_events_format = false;

    for line in header.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            in_events = trimmed.eq_ignore_ascii_case("[Events]");
            if in_events {
                has_events_section = true;
            }
        } else if in_events && trimmed.to_ascii_lowercase().starts_with("format:") {
            has_events_format = true;
        }
    }

    if !has_events_section {
        header.push_str("\n[Events]\n");
        header.push_str(DEFAULT_ASS_EVENTS_FORMAT);
        header.push('\n');
    } else if !has_events_format {
        header.push_str(DEFAULT_ASS_EVENTS_FORMAT);
        header.push('\n');
    }

    header
}

pub fn reconstruct_ass_dialogue(packet: &str, start_ms: u64, end_ms: u64) -> String {
    let cleaned = packet.trim_end_matches('\0').trim();
    if cleaned.len() >= 9 && cleaned[..9].eq_ignore_ascii_case("dialogue:") {
        return cleaned.replace("\r\n", "\\N").replace(['\r', '\n'], "\\N");
    }

    let start = format_ass_timestamp(start_ms);
    let end = format_ass_timestamp(end_ms);

    // Matroska S_TEXT/ASS & S_TEXT/SSA blocks use:
    // ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text
    let parts: Vec<&str> = cleaned.splitn(9, ',').collect();
    if parts.len() == 9 {
        let layer = parts[1].trim();
        let style = parts[2].trim();
        let name = parts[3].trim();
        let margin_l = parts[4].trim();
        let margin_r = parts[5].trim();
        let margin_v = parts[6].trim();
        let effect = parts[7].trim();
        let text = parts[8].replace("\r\n", "\\N").replace(['\r', '\n'], "\\N");

        let safe_layer = if layer.is_empty() { "0" } else { layer };
        let safe_style = if style.is_empty() { "Default" } else { style };
        let safe_ml = if margin_l.is_empty() { "0" } else { margin_l };
        let safe_mr = if margin_r.is_empty() { "0" } else { margin_r };
        let safe_mv = if margin_v.is_empty() { "0" } else { margin_v };

        return format!(
            "Dialogue: {safe_layer},{start},{end},{safe_style},{name},{safe_ml},{safe_mr},{safe_mv},{effect},{text}"
        );
    }

    let escaped = cleaned.replace("\r\n", "\\N").replace(['\r', '\n'], "\\N");
    format!("Dialogue: 0,{start},{end},Default,,0,0,0,,{escaped}")
}

fn build_ass_document(codec_private: Option<&[u8]>, cues: &[ResolvedCue]) -> String {
    let mut out = build_ass_header(codec_private);
    for cue in cues {
        out.push_str(&reconstruct_ass_dialogue(
            &cue.text,
            cue.start_ms,
            cue.end_ms,
        ));
        out.push('\n');
    }
    out
}

fn sanitize_filename_token(input: &str) -> String {
    input
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.' {
                ch
            } else {
                '_'
            }
        })
        .collect::<String>()
        .trim_matches(['.', '_', '-'])
        .to_string()
}

pub fn build_suggested_filename(
    source: &str,
    language: Option<&str>,
    track_number: u64,
    output_ext: &str,
) -> String {
    let normalized = source.replace('\\', "/");
    let without_query = normalized.split(['?', '#']).next().unwrap_or(&normalized);
    let last_segment = without_query
        .rsplit('/')
        .next()
        .unwrap_or("video")
        .to_string();
    let decoded = percent_decode_utf8(&last_segment);
    let after_colon = decoded.rsplit(':').next().unwrap_or(&decoded);
    let base_name = after_colon.rsplit('/').next().unwrap_or(after_colon);

    let stem_raw = match base_name.rfind('.') {
        Some(dot_idx) if dot_idx > 0 => &base_name[..dot_idx],
        _ => base_name,
    };
    let stem = sanitize_filename_token(stem_raw);
    let safe_stem = if stem.is_empty() {
        "video".to_string()
    } else {
        stem
    };

    let lang_suffix = language
        .map(sanitize_filename_token)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("track{track_number}"));

    format!("{safe_stem}.{lang_suffix}.{output_ext}")
}

fn has_ebml_magic_header<R: Read + Seek>(reader: &mut R) -> Result<bool, String> {
    let mut magic = [0u8; 4];
    let mut filled = 0usize;
    while filled < magic.len() {
        match reader.read(&mut magic[filled..]) {
            Ok(0) => return Ok(false),
            Ok(n) => filled += n,
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(err) => {
                return Err(format!("Failed to read video container header: {err}"));
            }
        }
    }
    reader
        .seek(SeekFrom::Start(0))
        .map_err(|err| format!("Failed to rewind video reader: {err}"))?;
    Ok(magic == EBML_MAGIC_HEADER)
}

pub fn inspect_tracks_from_reader<R: Read + Seek>(
    mut reader: R,
) -> Result<Vec<MkvSubtitleTrack>, String> {
    if !has_ebml_magic_header(&mut reader)? {
        return Ok(Vec::new());
    }

    let mkv = MatroskaFile::open(reader)
        .map_err(|err| format!("Failed to parse MKV/WebM container headers: {err}"))?;

    let mut tracks = Vec::new();
    for track in mkv.tracks() {
        if track.track_type() != TrackType::Subtitle {
            continue;
        }
        let codec_id = track.codec_id().to_string();
        let (format, extractable, unsupported_reason) = classify_subtitle_codec(&codec_id);
        let language = track
            .language_bcp47()
            .or_else(|| track.language())
            .map(str::trim)
            .filter(|lang| !lang.is_empty())
            .map(ToString::to_string);
        let name = track
            .name()
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .map(ToString::to_string);

        tracks.push(MkvSubtitleTrack {
            track_number: track.track_number().get(),
            codec_id,
            format: format.to_string(),
            extractable,
            unsupported_reason,
            language,
            name,
            is_default: track.flag_default(),
            is_forced: track.flag_forced(),
        });
    }

    Ok(tracks)
}

pub fn extract_track_from_reader<R: Read + Seek>(
    reader: R,
    source_hint: &str,
    track_number: u64,
) -> Result<MkvExtractedSubtitle, String> {
    let mut mkv = MatroskaFile::open(reader)
        .map_err(|err| format!("Failed to parse MKV/WebM container: {err}"))?;

    let timestamp_scale = mkv.info().timestamp_scale().get();

    let (codec_id, track_format, language, codec_private_raw, frame_encodings, private_encodings) = {
        let track = mkv
            .tracks()
            .iter()
            .find(|t| t.track_number().get() == track_number)
            .ok_or_else(|| format!("Subtitle track #{track_number} was not found in this MKV."))?;

        if track.track_type() != TrackType::Subtitle {
            return Err(format!("Track #{track_number} is not a subtitle track."));
        }

        let codec_id = track.codec_id().to_string();
        let (format, extractable, unsupported_reason) = classify_subtitle_codec(&codec_id);
        if !extractable {
            return Err(unsupported_reason.unwrap_or_else(|| {
                format!("Track #{track_number} ({codec_id}) cannot be extracted as text.")
            }));
        }

        let language = track
            .language_bcp47()
            .or_else(|| track.language())
            .map(str::trim)
            .filter(|lang| !lang.is_empty())
            .map(ToString::to_string);

        let frame_encodings = build_encoding_ops(track.content_encodings(), 1)?;
        let private_encodings = build_encoding_ops(track.content_encodings(), 2)?;

        (
            codec_id,
            format,
            language,
            track.codec_private().map(|bytes| bytes.to_vec()),
            frame_encodings,
            private_encodings,
        )
    };

    let codec_private = match codec_private_raw {
        Some(bytes) => Some(apply_encoding_ops(&bytes, &private_encodings)?),
        None => None,
    };

    let mut frame = Frame::default();
    let mut raw_cues = Vec::new();
    let mut index = 0usize;

    while mkv
        .next_frame(&mut frame)
        .map_err(|err| format!("Failed while reading MKV cluster frames: {err}"))?
    {
        if frame.track != track_number {
            continue;
        }

        let decoded_bytes = apply_encoding_ops(&frame.data, &frame_encodings)?;
        let decoded_text = String::from_utf8_lossy(&decoded_bytes)
            .trim_end_matches('\0')
            .to_string();
        if decoded_text.trim().is_empty() {
            continue;
        }

        let start_ms = scale_ticks_to_ms(frame.timestamp, timestamp_scale);
        let duration_ms = frame
            .duration
            .filter(|&dur| dur > 0)
            .map(|dur| scale_ticks_to_ms(dur, timestamp_scale));

        raw_cues.push(RawCue {
            original_index: index,
            start_ms,
            duration_ms,
            text: decoded_text,
        });
        index += 1;
    }

    let resolved = resolve_cues(raw_cues);
    let (output_format, content) = match track_format {
        "srt" => ("srt", build_srt_document(&resolved)),
        "vtt" => ("vtt", build_vtt_document(&resolved)),
        "ass" | "ssa" => (
            "ass",
            build_ass_document(codec_private.as_deref(), &resolved),
        ),
        other => {
            return Err(format!(
                "Unsupported subtitle track format '{other}' for track #{track_number}."
            ));
        }
    };

    let suggested_filename = build_suggested_filename(
        source_hint,
        language.as_deref(),
        track_number,
        output_format,
    );

    Ok(MkvExtractedSubtitle {
        track_number,
        codec_id,
        format: output_format.to_string(),
        suggested_filename,
        cue_count: resolved.len(),
        content,
    })
}

fn inspect_tracks_sync(
    app: &tauri::AppHandle,
    source: &str,
) -> Result<Vec<MkvSubtitleTrack>, String> {
    let reader = open_mkv_reader(app, source)?;
    inspect_tracks_from_reader(reader)
}

fn extract_track_sync(
    app: &tauri::AppHandle,
    source: &str,
    track_number: u64,
) -> Result<MkvExtractedSubtitle, String> {
    let reader = open_mkv_reader(app, source)?;
    extract_track_from_reader(reader, source, track_number)
}

#[tauri::command]
pub async fn mkv_inspect_tracks(
    app: tauri::AppHandle,
    source: String,
) -> Result<Vec<MkvSubtitleTrack>, String> {
    tauri::async_runtime::spawn_blocking(move || inspect_tracks_sync(&app, &source))
        .await
        .map_err(|err| format!("MKV inspection task panicked or was cancelled: {err}"))?
}

#[tauri::command]
pub async fn mkv_extract_track(
    app: tauri::AppHandle,
    source: String,
    track_number: u64,
) -> Result<MkvExtractedSubtitle, String> {
    tauri::async_runtime::spawn_blocking(move || extract_track_sync(&app, &source, track_number))
        .await
        .map_err(|err| format!("MKV extraction task panicked or was cancelled: {err}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{write::ZlibEncoder, Compression};
    use std::io::{Cursor, Write};

    fn ebml_vint_size(size: usize) -> Vec<u8> {
        if size < 0x7F {
            vec![(size as u8) | 0x80]
        } else if size < 0x3FFF {
            let val = (size as u16) | 0x4000;
            val.to_be_bytes().to_vec()
        } else {
            let val = (size as u32) | 0x2000_0000;
            val.to_be_bytes()[1..].to_vec()
        }
    }

    fn ebml_element(id: &[u8], payload: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(id.len() + 4 + payload.len());
        out.extend_from_slice(id);
        out.extend_from_slice(&ebml_vint_size(payload.len()));
        out.extend_from_slice(payload);
        out
    }

    fn ebml_uint(id: &[u8], value: u64) -> Vec<u8> {
        let bytes = value.to_be_bytes();
        let first_non_zero = bytes.iter().position(|&b| b != 0).unwrap_or(7);
        ebml_element(id, &bytes[first_non_zero..])
    }

    fn build_synthetic_mkv_bytes() -> Vec<u8> {
        // EBML Header
        let mut ebml_body = Vec::new();
        ebml_body.extend_from_slice(&ebml_element(&[0x42, 0x82], b"matroska"));
        ebml_body.extend_from_slice(&ebml_uint(&[0x42, 0x87], 4));
        ebml_body.extend_from_slice(&ebml_uint(&[0x42, 0x85], 2));
        let ebml_header = ebml_element(&[0x1A, 0x45, 0xDF, 0xA3], &ebml_body);

        // Segment Info
        let mut info_body = Vec::new();
        info_body.extend_from_slice(&ebml_uint(&[0x2A, 0xD7, 0xB1], 1_000_000));
        info_body.extend_from_slice(&ebml_element(&[0x4D, 0x80], b"subtitle-studio-test"));
        info_body.extend_from_slice(&ebml_element(&[0x57, 0x41], b"subtitle-studio-test"));
        let info = ebml_element(&[0x15, 0x49, 0xA9, 0x66], &info_body);

        // Track 1: S_TEXT/UTF8 (English)
        let mut track1_body = Vec::new();
        track1_body.extend_from_slice(&ebml_uint(&[0xD7], 1));
        track1_body.extend_from_slice(&ebml_uint(&[0x73, 0xC5], 101));
        track1_body.extend_from_slice(&ebml_uint(&[0x83], 17));
        track1_body.extend_from_slice(&ebml_uint(&[0x88], 1));
        track1_body.extend_from_slice(&ebml_element(&[0x86], b"S_TEXT/UTF8"));
        track1_body.extend_from_slice(&ebml_element(&[0x22, 0xB5, 0x9C], b"eng"));
        track1_body.extend_from_slice(&ebml_element(&[0x53, 0x6E], b"English Dialogue"));
        let track1 = ebml_element(&[0xAE], &track1_body);

        // Track 2: S_HDMV/PGS (Bitmap, non-extractable)
        let mut track2_body = Vec::new();
        track2_body.extend_from_slice(&ebml_uint(&[0xD7], 2));
        track2_body.extend_from_slice(&ebml_uint(&[0x73, 0xC5], 102));
        track2_body.extend_from_slice(&ebml_uint(&[0x83], 17));
        track2_body.extend_from_slice(&ebml_uint(&[0x88], 0));
        track2_body.extend_from_slice(&ebml_element(&[0x86], b"S_HDMV/PGS"));
        track2_body.extend_from_slice(&ebml_element(&[0x22, 0xB5, 0x9C], b"jpn"));
        let track2 = ebml_element(&[0xAE], &track2_body);

        let mut tracks_body = Vec::new();
        tracks_body.extend_from_slice(&track1);
        tracks_body.extend_from_slice(&track2);
        let tracks = ebml_element(&[0x16, 0x54, 0xAE, 0x6B], &tracks_body);

        // Cluster at 1000ms with two BlockGroups
        let mut block1_data = vec![0x81, 0x00, 0x00, 0x00]; // track 1, +0ms, flags 0
        block1_data.extend_from_slice(b"Hello from MKV!\0");
        let mut bg1_body = Vec::new();
        bg1_body.extend_from_slice(&ebml_element(&[0xA1], &block1_data));
        bg1_body.extend_from_slice(&ebml_uint(&[0x9B], 2_500));
        let bg1 = ebml_element(&[0xA0], &bg1_body);

        let mut block2_data = vec![0x81, 0x0F, 0xA0, 0x00]; // track 1, +4000ms, flags 0
        block2_data.extend_from_slice(b"Second line");
        let bg2 = ebml_element(&[0xA0], &ebml_element(&[0xA1], &block2_data));

        let mut cluster_body = Vec::new();
        cluster_body.extend_from_slice(&ebml_uint(&[0xE7], 1_000));
        cluster_body.extend_from_slice(&bg1);
        cluster_body.extend_from_slice(&bg2);
        let cluster = ebml_element(&[0x1F, 0x43, 0xB6, 0x75], &cluster_body);

        let mut segment_body = Vec::new();
        segment_body.extend_from_slice(&info);
        segment_body.extend_from_slice(&tracks);
        segment_body.extend_from_slice(&cluster);
        let segment = ebml_element(&[0x18, 0x53, 0x80, 0x67], &segment_body);

        let mut mkv_bytes = Vec::new();
        mkv_bytes.extend_from_slice(&ebml_header);
        mkv_bytes.extend_from_slice(&segment);
        mkv_bytes
    }

    #[test]
    fn timestamp_scaling_and_formatting() {
        assert_eq!(scale_ticks_to_ms(2_500, 1_000_000), 2_500);
        assert_eq!(scale_ticks_to_ms(5_000, 500_000), 2_500);
        assert_eq!(format_srt_timestamp(3_723_456), "01:02:03,456");
        assert_eq!(format_vtt_timestamp(3_723_456), "01:02:03.456");
        assert_eq!(format_ass_timestamp(3_723_456), "1:02:03.45");
    }

    #[test]
    fn ass_packet_reconstruction_preserves_commas_and_headers() {
        let packet = "12,2,Sign,Speaker,0,0,0,,Wait, stop, don't move!\nRight now";
        let dialogue = reconstruct_ass_dialogue(packet, 1_500, 4_250);
        assert_eq!(
            dialogue,
            "Dialogue: 2,0:00:01.50,0:00:04.25,Sign,Speaker,0,0,0,,Wait, stop, don't move!\\NRight now"
        );

        let fallback = build_ass_document(
            None,
            &[ResolvedCue {
                start_ms: 1_000,
                end_ms: 3_000,
                text: "0,0,Default,,0,0,0,,Hello, world!".to_string(),
            }],
        );
        assert!(fallback.contains("[Script Info]"));
        assert!(fallback.contains("[Events]"));
        assert!(
            fallback.contains("Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Hello, world!")
        );
    }

    #[test]
    fn srt_chronological_sort_and_missing_duration_fallback() {
        let resolved = resolve_cues(vec![
            RawCue {
                original_index: 0,
                start_ms: 5_000,
                duration_ms: None,
                text: "Second cue".to_string(),
            },
            RawCue {
                original_index: 1,
                start_ms: 1_000,
                duration_ms: None,
                text: "First cue".to_string(),
            },
        ]);

        assert_eq!(resolved.len(), 2);
        assert_eq!(resolved[0].start_ms, 1_000);
        assert_eq!(resolved[0].end_ms, 5_000);
        assert_eq!(resolved[1].start_ms, 5_000);
        assert_eq!(resolved[1].end_ms, 8_000);

        let srt = build_srt_document(&resolved);
        assert!(srt.contains("1\n00:00:01,000 --> 00:00:05,000\nFirst cue\n\n"));
        assert!(srt.contains("2\n00:00:05,000 --> 00:00:08,000\nSecond cue\n\n"));
    }

    #[test]
    fn zlib_and_header_stripping_payload_decoding() {
        let original = b"0,0,Default,,0,0,0,,Compressed subtitle line";
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(original).expect("zlib write");
        let compressed = encoder.finish().expect("zlib finish");

        let decoded_zlib =
            apply_encoding_ops(&compressed, &[EncodingOp::Zlib]).expect("zlib decode");
        assert_eq!(decoded_zlib, original);

        let stripped = b"world!";
        let decoded_strip =
            apply_encoding_ops(stripped, &[EncodingOp::HeaderStrip(b"Hello, ".to_vec())])
                .expect("strip decode");
        assert_eq!(decoded_strip, b"Hello, world!");
    }

    #[test]
    fn bitmap_codecs_and_local_path_resolution() {
        let (fmt_pgs, ext_pgs, reason_pgs) = classify_subtitle_codec("S_HDMV/PGS");
        assert_eq!(fmt_pgs, "bitmap");
        assert!(!ext_pgs);
        assert!(reason_pgs.is_some());

        let (fmt_vob, ext_vob, _) = classify_subtitle_codec("S_VOBSUB");
        assert_eq!(fmt_vob, "bitmap");
        assert!(!ext_vob);

        let posix = resolve_local_source_path("file:///home/user/My%20Anime%20%231.mkv")
            .expect("posix file uri");
        assert_eq!(posix, PathBuf::from("/home/user/My Anime #1.mkv"));

        let win = resolve_local_source_path("file:///C:/Videos/Episode%2001.mkv")
            .expect("windows file uri");
        assert_eq!(win, PathBuf::from("C:/Videos/Episode 01.mkv"));

        let remote_err = resolve_local_source_path("https://example.com/movie.mkv")
            .expect_err("https must fail");
        assert!(remote_err.contains("local video files"));
    }

    #[test]
    fn end_to_end_synthetic_mkv_inspect_and_extract() {
        let bytes = build_synthetic_mkv_bytes();
        let tracks = inspect_tracks_from_reader(Cursor::new(bytes.clone())).expect("inspect");
        assert_eq!(tracks.len(), 2);
        assert_eq!(tracks[0].track_number, 1);
        assert_eq!(tracks[0].format, "srt");
        assert!(tracks[0].extractable);
        assert_eq!(tracks[0].language.as_deref(), Some("eng"));
        assert_eq!(tracks[0].name.as_deref(), Some("English Dialogue"));
        assert!(tracks[0].is_default);

        assert_eq!(tracks[1].track_number, 2);
        assert_eq!(tracks[1].format, "bitmap");
        assert!(!tracks[1].extractable);

        let extracted =
            extract_track_from_reader(Cursor::new(bytes.clone()), "/videos/ep01.mkv", 1)
                .expect("extract track 1");
        assert_eq!(extracted.format, "srt");
        assert_eq!(extracted.cue_count, 2);
        assert_eq!(extracted.suggested_filename, "ep01.eng.srt");
        assert!(extracted
            .content
            .contains("1\n00:00:01,000 --> 00:00:03,500\nHello from MKV!\n\n"));
        assert!(extracted
            .content
            .contains("2\n00:00:05,000 --> 00:00:08,000\nSecond line\n\n"));

        let bitmap_err = extract_track_from_reader(Cursor::new(bytes), "/videos/ep01.mkv", 2)
            .expect_err("bitmap track should fail extraction");
        assert!(bitmap_err.contains("OCR"));
    }

    #[test]
    fn non_matroska_header_returns_empty_tracks_cleanly() {
        let mp4_ftyp = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom";
        let tracks = inspect_tracks_from_reader(Cursor::new(mp4_ftyp.as_slice()))
            .expect("non-MKV MP4 header must not error");
        assert!(tracks.is_empty());

        let empty_tracks = inspect_tracks_from_reader(Cursor::new(b"".as_slice()))
            .expect("empty input must return empty tracks cleanly");
        assert!(empty_tracks.is_empty());
    }
}
