// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

//! Serves the open profile's media folder to card content over the `media`
//! scheme (`http://media.localhost/<file>` on Windows, `media://localhost/<file>`
//! elsewhere). Only plain file names inside the media folder are served, and
//! byte ranges are supported so audio and video can seek.
//!
//! A media file opened as a page runs nothing: every file carries a sandbox
//! policy with no script or network sources, and `nosniff`, so an `.html` file added to the
//! media folder cannot become a page with scripts (ADR 0004). Images, sounds,
//! scripts and styles that the card page loads are unaffected, since a
//! policy applies only to the document it arrives with.

use std::fs::File;
use std::io::Read;
use std::io::Seek;
use std::io::SeekFrom;
use std::path::PathBuf;

use percent_encoding::percent_decode_str;
use tauri::http::header;
use tauri::http::Request;
use tauri::http::Response;
use tauri::http::StatusCode;

fn status(code: StatusCode) -> Response<Vec<u8>> {
    Response::builder()
        .status(code)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(Vec::new())
        .unwrap()
}

/// Maps a request path to a file in the media folder, refusing anything that
/// could leave it (including symlinks pointing outside the media folder and
/// Windows reserved device names).
fn resolve(media_folder: &PathBuf, path: &str) -> Option<PathBuf> {
    let decoded = percent_decode_str(path.trim_start_matches('/'))
        .decode_utf8()
        .ok()?
        .into_owned();
    if !plain_name(&decoded) || is_windows_device_name(&decoded) {
        return None;
    }
    let joined = media_folder.join(decoded);
    // If both the folder and target exist on disk, verify symlinks cannot escape media_folder.
    if let (Ok(canon_dir), Ok(canon_file)) = (std::fs::canonicalize(media_folder), std::fs::canonicalize(&joined)) {
        if !canon_file.starts_with(&canon_dir) {
            return None;
        }
        return Some(canon_file);
    }
    Some(joined)
}

fn is_windows_device_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name).to_ascii_uppercase();
    matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL"
            | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
            | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
    )
}

/// A single file name that cannot leave the folder it is joined to: no
/// separators, no drive prefix, and not `.` or `..`. The plugin scheme applies
/// the same rule to every segment of a plugin's paths.
pub(crate) fn plain_name(name: &str) -> bool {
    !(name.is_empty() || name.contains(['/', '\\', ':', '\0']) || name == "." || name == "..")
}

fn parse_range(value: &str, len: u64) -> Option<(u64, u64)> {
    let spec = value.strip_prefix("bytes=")?.split(',').next()?.trim();
    let (start, end) = spec.split_once('-')?;
    let (start, end) = if start.is_empty() {
        let suffix: u64 = end.parse().ok()?;
        (len.saturating_sub(suffix), len.checked_sub(1)?)
    } else {
        let start: u64 = start.parse().ok()?;
        let end = if end.is_empty() {
            len.checked_sub(1)?
        } else {
            end.parse::<u64>().ok()?.min(len.checked_sub(1)?)
        };
        (start, end)
    };
    (start <= end && end < len).then_some((start, end))
}

/// The card page and MathJax, embedded at build time from `src-tauri/card`.
static CARD_ASSETS: include_dir::Dir<'_> = include_dir::include_dir!("$CARGO_MANIFEST_DIR/card");

fn serve_card_asset(path: &str) -> Response<Vec<u8>> {
    let Some(file) = CARD_ASSETS.get_file(path) else {
        return status(StatusCode::NOT_FOUND);
    };
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime.essence_str())
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "max-age=3600")
        .body(file.contents().to_vec())
        .unwrap()
}

/// No scripts and no network. Styles, images and fonts stay, because an SVG
/// shown as an image also gets this policy and often styles itself inline.
const MEDIA_FILE_CSP: &str =
    "sandbox; default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:";

pub fn serve(media_folder: Option<PathBuf>, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if let Some(asset) = request.uri().path().strip_prefix("/_hayaki/") {
        return serve_card_asset(asset);
    }
    let Some(media_folder) = media_folder else {
        return status(StatusCode::SERVICE_UNAVAILABLE);
    };
    let Some(path) = resolve(&media_folder, request.uri().path()) else {
        return status(StatusCode::BAD_REQUEST);
    };
    let Ok(mut file) = File::open(&path) else {
        return status(StatusCode::NOT_FOUND);
    };
    let meta = file.metadata().ok();
    let len = meta.as_ref().map(|m| m.len()).unwrap_or_default();
    let etag = meta
        .as_ref()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| format!("\"{len}-{}\"", d.as_nanos()));
    if let (Some(tag), Some(inm)) = (&etag, request.headers().get(header::IF_NONE_MATCH).and_then(|v| v.to_str().ok())) {
        if inm.trim() == tag.as_str() {
            return Response::builder()
                .status(StatusCode::NOT_MODIFIED)
                .header(header::ETAG, tag.as_str())
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header(header::CACHE_CONTROL, "no-cache")
                .body(Vec::new())
                .unwrap();
        }
    }
    let mime = mime_guess::from_path(&path).first_or_octet_stream();
    let mut builder = Response::builder()
        .header(header::CONTENT_TYPE, mime.essence_str())
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "no-cache")
        .header(header::CONTENT_SECURITY_POLICY, MEDIA_FILE_CSP)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    if let Some(tag) = &etag {
        builder = builder.header(header::ETAG, tag.as_str());
    }

    let range = request
        .headers()
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok())
        .map(|value| parse_range(value, len));
    match range {
        Some(Some((start, end))) => {
            let mut body = vec![0; (end - start + 1) as usize];
            if file.seek(SeekFrom::Start(start)).is_err() || file.read_exact(&mut body).is_err() {
                return status(StatusCode::INTERNAL_SERVER_ERROR);
            }
            builder
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"))
                .body(body)
                .unwrap()
        }
        Some(None) => Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{len}"))
            .body(Vec::new())
            .unwrap(),
        None => {
            let mut body = Vec::with_capacity(len as usize);
            if file.read_to_end(&mut body).is_err() {
                return status(StatusCode::INTERNAL_SERVER_ERROR);
            }
            builder.status(StatusCode::OK).body(body).unwrap()
        }
    }
}

const MAX_CHOSEN_FILE_BYTES: u64 = 256 * 1024 * 1024;

/// Reads a file the person chose (through the open dialog or a drop), so the
/// interface can add it to the media folder with the core's AddMediaFile.
#[tauri::command]
pub async fn read_chosen_file(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let meta = std::fs::metadata(&path).map_err(|err| err.to_string())?;
        if !meta.is_file() {
            return Err("selected path is not a regular file".into());
        }
        if meta.len() > MAX_CHOSEN_FILE_BYTES {
            return Err("selected file exceeds 256 MiB limit".into());
        }
        std::fs::read(&path).map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| err.to_string())?
    .map(tauri::ipc::Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_paths_outside_the_folder() {
        let folder = PathBuf::from("media");
        assert!(resolve(&folder, "/..").is_none());
        assert!(resolve(&folder, "/a%2Fb.png").is_none());
        assert!(resolve(&folder, "/..%5Csecret").is_none());
        assert!(resolve(&folder, "/C:x").is_none());
        assert_eq!(
            resolve(&folder, "/%E7%8C%AB.jpg"),
            Some(folder.join("猫.jpg"))
        );
    }

    fn get(folder: &std::path::Path, path: &str, range: Option<&str>) -> Response<Vec<u8>> {
        let mut request = Request::builder().uri(format!("media://localhost{path}"));
        if let Some(range) = range {
            request = request.header(header::RANGE, range);
        }
        serve(Some(folder.to_path_buf()), &request.body(Vec::new()).unwrap())
    }

    #[test]
    fn media_files_run_nothing_when_opened_as_a_page() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("x.html"), "<script>1</script>").unwrap();
        for response in [get(dir.path(), "/x.html", None), get(dir.path(), "/x.html", Some("bytes=0-3"))] {
            assert!(response.status().is_success());
            let policy = response.headers()[header::CONTENT_SECURITY_POLICY].to_str().unwrap();
            assert!(policy.starts_with("sandbox; default-src 'none';"), "{policy}");
            assert!(!policy.contains("script-src") && !policy.contains("connect-src"), "{policy}");
            assert_eq!(response.headers()[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
        }
        // The card page is the interface's own and keeps its scripts.
        let card = get(dir.path(), "/_hayaki/card.html", None);
        assert!(card.status().is_success());
        assert!(card.headers().get(header::CONTENT_SECURITY_POLICY).is_none());
    }

    #[test]
    fn parses_ranges() {
        assert_eq!(parse_range("bytes=0-9", 100), Some((0, 9)));
        assert_eq!(parse_range("bytes=90-", 100), Some((90, 99)));
        assert_eq!(parse_range("bytes=-10", 100), Some((90, 99)));
        assert_eq!(parse_range("bytes=50-500", 100), Some((50, 99)));
        assert_eq!(parse_range("bytes=200-300", 100), None);
    }
}
