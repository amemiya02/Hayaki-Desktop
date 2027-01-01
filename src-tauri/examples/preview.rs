// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

//! Development only: serves the real core to the interface running in an
//! ordinary browser, so `scripts/preview.mjs` can render, drive and measure
//! every screen without opening a window. Listens on this computer only.
//! Never run on a real collection.
//!
//!   cargo run --example preview -- <folder holding collection.anki2> [port]

use std::path::PathBuf;
use std::sync::Arc;

use anki::backend::init_backend;
use anki::backend::Backend;
use anki::services::BackendCollectionService;
use anki_proto::backend::BackendInit;
use anki_proto::collection::OpenCollectionRequest;
use axum::body::Bytes;
use axum::extract::Path;
use axum::extract::State;
use axum::http::header;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::routing::post;
use axum::Router;
use prost::Message;

struct Preview {
    backend: Backend,
    media: PathBuf,
}

/// One core method, answered as the shell's `core_call` answers it: a status
/// byte, then the response or the error.
async fn core(State(preview): State<Arc<Preview>>, Path((service, method)): Path<(u32, u32)>, body: Bytes) -> Vec<u8> {
    let backend = preview.backend.clone();
    tokio::task::spawn_blocking(move || {
        let (status, mut bytes) = match backend.run_service_method(service, method, &body) {
            Ok(bytes) => (0, bytes),
            Err(bytes) => (1, bytes),
        };
        bytes.insert(0, status);
        bytes
    })
    .await
    .expect("the core panicked")
}

/// The shell's commands for Notes that share a GUID, which are the core's work too.
async fn shared_guids(State(preview): State<Arc<Preview>>, Path(command): Path<String>, body: Bytes) -> impl IntoResponse {
    let work = move || match command.as_str() {
        "shared_guids_count" => hayaki_lib::shared_guids::count(&preview.backend).map(|count| count.to_string().into_bytes()),
        "shared_guids_repair" => {
            let args: serde_json::Value = serde_json::from_slice(&body).map_err(|err| err.to_string())?;
            hayaki_lib::shared_guids::repair(&preview.backend, args["step"].as_str().unwrap_or_default()).map(|done| done.encode_to_vec())
        }
        _ => Err(format!("no such command: {command}")),
    };
    match tokio::task::spawn_blocking(work).await.expect("the core panicked") {
        Ok(bytes) => bytes.into_response(),
        Err(message) => (StatusCode::INTERNAL_SERVER_ERROR, message).into_response(),
    }
}

/// The card page's own files, and the collection's media.
async fn media(State(preview): State<Arc<Preview>>, Path(path): Path<String>) -> impl IntoResponse {
    let file = match path.strip_prefix("_hayaki/") {
        Some(asset) => PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("card").join(asset),
        None => preview.media.join(&path),
    };
    // Plain relative names only: an absolute path or `..` would leave the folder.
    if !std::path::Path::new(&path).components().all(|part| matches!(part, std::path::Component::Normal(_))) {
        return StatusCode::BAD_REQUEST.into_response();
    }
    match std::fs::read(&file) {
        Ok(bytes) => {
            let mime = mime_guess::from_path(&file).first_or_octet_stream();
            ([(header::CONTENT_TYPE, mime.essence_str().to_string())], bytes).into_response()
        }
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

fn main() -> anyhow::Result<()> {
    let mut args = std::env::args().skip(1);
    let folder = PathBuf::from(args.next().expect("usage: preview <folder> [port]"));
    let port: u16 = args.next().map(|p| p.parse()).transpose()?.unwrap_or(1430);
    let langs = std::env::var("PREVIEW_LANG").unwrap_or_else(|_| "en".into());

    let init = BackendInit {
        preferred_langs: langs.split(',').map(str::to_string).collect(),
        ..Default::default()
    };
    let backend = init_backend(&init.encode_to_vec()).map_err(anyhow::Error::msg)?;
    let media_folder = folder.join("collection.media");
    std::fs::create_dir_all(&media_folder)?;
    backend.open_collection(OpenCollectionRequest {
        collection_path: folder.join("collection.anki2").to_string_lossy().into(),
        media_folder_path: media_folder.to_string_lossy().into(),
        media_db_path: folder.join("collection.media.db2").to_string_lossy().into(),
    })?;

    let app = Router::new()
        .route("/core/{service}/{method}", post(core))
        .route("/shell/{command}", post(shared_guids))
        .route("/media/{*path}", get(media))
        .with_state(Arc::new(Preview { backend, media: media_folder }));
    let runtime = tokio::runtime::Builder::new_multi_thread().enable_all().build()?;
    runtime.block_on(async {
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
        println!("ready on {port}");
        axum::serve(listener, app).await?;
        Ok(())
    })
}
