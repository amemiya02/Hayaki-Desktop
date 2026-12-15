// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * WebView2's own accelerators (reload, history, print, view source, and
 * developer tools in release builds) would replace the app. Their default is
 * cancelled in the capture phase, before the web view acts, while the event
 * still travels on, so Anki's F5 (record), Ctrl+R (clear formatting) and R
 * (replay) handlers run as usual (they test `handledByPage`, not
 * `defaultPrevented`). WKWebView on macOS has none of these, and there a
 * cancelled key equivalent would also keep the menu bar from running it, and
 * ⌥← and ⌥→ move by word in text: nothing is cancelled.
 */
export function isWebViewAccelerator(
  e: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
  dev: boolean,
  mac = false,
): boolean {
  if (mac) return false;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (e.key === "F5" || e.key === "BrowserRefresh" || e.key === "BrowserBack" || e.key === "BrowserForward") return true;
  if (e.altKey && !mod && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return true;
  if (mod && !e.altKey) {
    if (key === "r" || key === "p" || key === "u") return true;
    if (e.shiftKey && key === "i" && !dev) return true;
  }
  return false;
}
