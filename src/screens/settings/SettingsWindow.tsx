// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The Settings window (⌘,; DESIGN.md › Layout): a toolbar
 * of panes over the chosen pane's groups. The window is 680 wide and as tall
 * as the pane, up to 85% of its screen; its title names the pane, and it
 * opens at the pane asked for or the last one shown. It closes with ⌘W, not
 * Esc, as a macOS settings window does.
 *
 * The window is created hidden; it shows once the first pane has its data and
 * the window has its height, so it never appears at the wrong size.
 */
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { currentMonitor, getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";

import { cn } from "@/components/ui";
import { t } from "@/lib/i18n";
import { useApp } from "@/lib/session-store";
import { forgetUnanswered, preferenceAnswered } from "@/screens/preferences/change";
import { onCollectionReset, onWindowMessage, windowParam, type SettingsPane } from "@/shell/window-bridge";

import { fitHeight, initialPane, isSettingsPane, paneAfterKey, SETTINGS_WIDTH } from "./layout";
import { PaneContent, paneLabel, PANES } from "./panes";

const PANE_KEY = "hayaki.settings.pane";

/** How long the first show waits for the pane's data before showing it anyway. */
const SHOW_WAIT_MS = 600;

function lastPane(): string | null {
  try {
    return localStorage.getItem(PANE_KEY);
  } catch {
    return null;
  }
}

/**
 * Keeps the window as tall as the band plus the pane. While the pane's data
 * loads the window keeps its height, so it resizes once, to the loaded pane,
 * not to a spinner and then again.
 */
function useFitWindow(band: RefObject<HTMLElement | null>, body: RefObject<HTMLElement | null>) {
  const client = useQueryClient();
  const fetching = useIsFetching();
  const [waited, setWaited] = useState(false);
  const phase = useRef<"hidden" | "showing" | "shown">("hidden");
  const height = useRef(0);

  const fit = useCallback(
    async (evenWhileLoading = false) => {
      if (!evenWhileLoading && client.isFetching() > 0) return;
      const monitor = await currentMonitor().catch(() => null);
      const top = band.current;
      const content = body.current;
      if (!top || !content) return;
      // CSS pixels are logical pixels unless the web view is zoomed.
      const ratio = window.innerWidth > 0 ? SETTINGS_WIDTH / window.innerWidth : 1;
      const zoom = Math.abs(ratio - 1) > 0.02 ? ratio : 1;
      const wanted = (top.getBoundingClientRect().height + content.getBoundingClientRect().height) * zoom;
      const screen = monitor ? monitor.size.height / monitor.scaleFactor : window.screen?.availHeight || null;
      const next = fitHeight(wanted, screen);
      if (next === height.current) return;
      height.current = next;
      await getCurrentWindow().setSize(new LogicalSize(SETTINGS_WIDTH, next));
    },
    [band, body, client],
  );

  // First show: after the first pane's effects have started its queries,
  // once they settle (or after a short wait). Measured with layout reads,
  // not a ResizeObserver or an animation frame, which a hidden WKWebView
  // window does not run.
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), SHOW_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (phase.current !== "hidden" || (client.isFetching() > 0 && !waited)) return;
    phase.current = "showing";
    const win = getCurrentWindow();
    void fit(true)
      .catch(() => undefined)
      .then(() => win.show())
      .then(() => win.setFocus())
      .catch(() => undefined)
      .finally(() => {
        phase.current = "shown";
        // Whatever changed while it was showing.
        void fit().catch(() => undefined);
      });
  }, [client, fetching, waited, fit]);

  // Afterwards: another pane, its data arriving, a row appearing.
  useEffect(() => {
    if (phase.current === "shown") void fit().catch(() => undefined);
  });
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (phase.current === "shown") void fit().catch(() => undefined);
    });
    if (band.current) observer.observe(band.current);
    if (body.current) observer.observe(body.current);
    return () => observer.disconnect();
  }, [band, body, fit]);
}

export function SettingsWindow() {
  const [pane, setPane] = useState<SettingsPane>(() => initialPane(windowParam("pane"), lastPane()));
  const client = useQueryClient();
  const band = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const label = paneLabel(pane);
  // The window re-renders as queries start and stop (for its height); the pane need not.
  const content = useMemo(() => <PaneContent key={pane} pane={pane} />, [pane]);

  useFitWindow(band, body);

  useEffect(() => {
    try {
      localStorage.setItem(PANE_KEY, pane);
    } catch {
      // Without storage the window opens at General next time.
    }
    // A reload (a new language) comes back to this pane, not the one the window opened at.
    const url = new URL(window.location.href);
    url.searchParams.set("pane", pane);
    window.history.replaceState(window.history.state, "", url);
    scroller.current?.scrollTo({ top: 0 });
  }, [pane]);

  // The window title names the pane; on macOS the system draws it.
  useEffect(() => {
    document.title = label;
    void getCurrentWindow()
      .setTitle(label)
      .catch(() => undefined);
  }, [label]);

  // The main window asks for a pane (⌘, from a screen, Tools ▸ Backups…), answers for a preference or has switched the language.
  useEffect(
    () =>
      onWindowMessage((message) => {
        if (message.kind === "settings-pane" && isSettingsPane(message.pane)) setPane(message.pane);
        else if (message.kind === "preference-saved") preferenceAnswered(client, message.error);
        else if (message.kind === "language-changed") window.location.reload();
      }),
    [client],
  );

  useEffect(() => onCollectionReset(() => forgetUnanswered(client)), [client]);

  // Coming back to this window, read again what the main window may have
  // changed meanwhile: the sync account, a restored backup, profiles.
  useEffect(() => {
    let left = false;
    const unlisten = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (!focused) {
        left = true;
        return;
      }
      if (!left) return;
      left = false;
      void client.invalidateQueries();
      void useApp
        .getState()
        .refreshProfiles()
        .catch(() => undefined);
    });
    return () => void unlisten.then((stop) => stop());
  }, [client]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = paneAfterKey(pane, e.key, document.documentElement.dir === "rtl");
    if (!next) return;
    e.preventDefault();
    setPane(next);
    tabs.current?.querySelector<HTMLButtonElement>(`#settings-tab-${next}`)?.focus();
  };

  return (
    <div className="flex h-screen flex-col bg-bg text-ink">
      {/* On macOS the title bar is an overlay: the band starts under it and leaves the system 28px for the title. */}
      <header
        ref={band}
        data-tauri-drag-region
        className="shrink-0 select-none border-b border-line bg-surface-2 px-2.5 pb-2 pt-2 [:root[data-platform=mac]_&]:pt-8"
      >
        <div ref={tabs} role="tablist" aria-label={t("nav.settings")} data-tauri-drag-region className="flex justify-center gap-0.5">
          {PANES.map(({ id, icon: Icon, label: name }) => {
            const selected = id === pane;
            return (
              <button
                key={id}
                id={`settings-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls="settings-pane"
                tabIndex={selected ? 0 : -1}
                onClick={() => setPane(id)}
                onKeyDown={onKeyDown}
                className={cn(
                  "flex h-[50px] min-w-[72px] flex-col items-center justify-center gap-[3px] rounded-[8px] px-1.5 outline-none",
                  "transition-colors duration-[var(--dur-fast)]",
                  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                  selected ? "bg-selected text-ink inactive:bg-selected-idle" : "text-ink-2 hover:bg-selected-idle",
                )}
              >
                <Icon aria-hidden className="size-5" strokeWidth={1.75} />
                <span className="whitespace-nowrap text-micro leading-[14px]">{name()}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div ref={body} id="settings-pane" role="tabpanel" aria-labelledby={`settings-tab-${pane}`} className="mx-auto box-content max-w-[632px] p-6">
          {content}
        </div>
      </main>
    </div>
  );
}
