// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

//! Packages opened from outside the app: a double-clicked `.apkg` or
//! `.colpkg`. Windows and Linux start the app with the file as an argument;
//! when it already runs, the single-instance plugin hands the arguments over
//! and ends the new process, which could not open the collection anyway (the
//! core locks it). macOS sends the running app an event. The files wait here
//! until the interface takes them.

use std::path::Path;
use std::sync::Mutex;

use tauri::AppHandle;
use tauri::Emitter;
use tauri::Manager;
use tauri::State;

const RECEIVED: &str = "opened-files://received";

#[derive(Default)]
pub struct OpenedFiles(Mutex<Vec<String>>);

/// The packages among a process's arguments, the first of which is the
/// program. `cwd` is the folder that process started in.
fn packages(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .map(|arg| cwd.join(arg))
        .filter(|path| {
            path.extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("apkg") || ext.eq_ignore_ascii_case("colpkg"))
                && path.is_file()
        })
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}

impl OpenedFiles {
    /// With the files this process was started with.
    pub fn from_launch() -> Self {
        let args = std::env::args_os().map(|arg| arg.to_string_lossy().into_owned());
        OpenedFiles(Mutex::new(packages(args, &std::env::current_dir().unwrap_or_default())))
    }

    fn add(&self, paths: Vec<String>) {
        self.0.lock().unwrap().extend(paths);
    }

    fn take(&self) -> Vec<String> {
        std::mem::take(&mut *self.0.lock().unwrap())
    }
}

fn receive(app: &AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    app.state::<OpenedFiles>().add(paths);
    // An interface still starting asks by itself once it listens.
    let _ = app.emit_to("main", RECEIVED, ());
}

/// What Tauri starts the app with again, for an update or another data
/// folder: without the files, which would be offered for import once more.
pub fn restart_env() -> tauri::Env {
    let mut env = tauri::Env::default();
    env.args_os.truncate(1);
    env
}

fn bring_forward(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        // A window still hidden shows itself after its first paint.
        if window.is_visible().unwrap_or(false) {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }
}

/// The app was started again while it runs: its window comes forward, and the
/// files the new process was given are opened here.
#[cfg(not(target_os = "macos"))]
pub fn started_again(app: &AppHandle, args: Vec<String>, cwd: String) {
    bring_forward(app);
    receive(app, packages(args, Path::new(&cwd)));
}

/// Files opened with the app, from Finder.
#[cfg(target_os = "macos")]
pub fn opened(app: &AppHandle, urls: &[tauri::Url]) {
    let paths = urls
        .iter()
        .filter_map(|url| url.to_file_path().ok())
        .map(|path| path.to_string_lossy().into_owned())
        .collect();
    bring_forward(app);
    receive(app, paths);
}

/// The files waiting to be opened; each is handed over once.
#[tauri::command]
pub fn opened_files_take(files: State<'_, OpenedFiles>) -> Vec<String> {
    files.take()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_packages_among_the_arguments() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["日本語 deck.apkg", "All.COLPKG", "notes.txt"] {
            std::fs::write(dir.path().join(name), "").unwrap();
        }
        let absolute = dir.path().join("日本語 deck.apkg").to_string_lossy().into_owned();
        let args = ["hayaki.exe", "--flag", &absolute, "All.COLPKG", "notes.txt", "missing.apkg"];
        assert_eq!(
            packages(args.map(String::from), dir.path()),
            [absolute.clone(), dir.path().join("All.COLPKG").to_string_lossy().into_owned()]
        );
        // The program itself is not a file to open.
        assert!(packages([absolute], dir.path()).is_empty());
    }

    #[test]
    fn hands_each_file_over_once() {
        let files = OpenedFiles::default();
        files.add(vec!["a.apkg".into()]);
        files.add(vec!["b.apkg".into()]);
        assert_eq!(files.take(), ["a.apkg", "b.apkg"]);
        assert!(files.take().is_empty());
    }
}
