// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The Settings and Add windows (REDESIGN-DESKTOP.md §3.5). Each attaches to
 * the profile the main window has open (the Rust core is shared), follows
 * the same appearance and preferences, and hands navigation, sync and other
 * main-window work to the main window. Each window shows itself once its
 * content has its size.
 */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { lazy, Suspense, useEffect } from "react";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppToaster, Button, Spinner, TooltipProvider } from "@/components/ui";
import { ConfirmHost } from "@/components/confirm";
import { isMacPlatform } from "@/lib/chord";
import { t } from "@/lib/i18n";
import { setRouteRedirect } from "@/lib/nav";
import { useApp } from "@/lib/session-store";
import { useAppearanceSync, useWindowMaterial } from "@/lib/useAppearance";
import { useWebViewAccelerators } from "./accelerators-hook";

import { editInFocusedField, pressChord } from "./synthetic-keys";
import { onEditCommand, openAddWindow, openSettingsWindow, sendToMain, shareStateAcrossWindows, windowKind } from "./window-bridge";
import { trackFullscreen, trackWindowFocus } from "./window-frame";

const SettingsWindow = lazy(() => import("@/screens/settings/SettingsWindow").then((m) => ({ default: m.SettingsWindow })));
const AddWindow = lazy(() => import("@/screens/add/AddWindow").then((m) => ({ default: m.AddWindow })));

function useSecondaryPlumbing(kind: "settings" | "add"): void {
  useEffect(() => {
    shareStateAcrossWindows();
    trackWindowFocus();
    const stopFullscreen = trackFullscreen();
    // The Add window keeps Add and Image Occlusion; everything else is the main window's.
    setRouteRedirect((route) => {
      if (kind === "add" && (route.name === "add" || route.name === "image-occlusion")) return false;
      if (route.name === "settings") void openSettingsWindow();
      else if (route.name === "add") void openAddWindow();
      else void sendToMain({ kind: "navigate", route });
      return true;
    });
    // Undo, Redo and Find from the menu bar, whose scripts run in the main window.
    const stopEdit = onEditCommand((command) => {
      if (command === "find") pressChord("Ctrl+F");
      else editInFocusedField(command);
    });
    // ⌘W closes it on macOS through the menu bar; Windows and Linux have none, so Ctrl+W is heard
    // here (the Add window has its own, which asks before dropping text).
    const closeKey = (e: KeyboardEvent) => {
      if (kind !== "settings" || isMacPlatform() || e.defaultPrevented) return;
      if (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === "KeyW") {
        e.preventDefault();
        void getCurrentWindow().close();
      }
    };
    window.addEventListener("keydown", closeKey);
    return () => {
      window.removeEventListener("keydown", closeKey);
      stopFullscreen();
      stopEdit();
      setRouteRedirect(null);
    };
  }, [kind]);
}

function Attaching() {
  const status = useApp((s) => s.status);
  const error = useApp((s) => s.error);
  if (status === "error") {
    return (
      <div data-tauri-drag-region className="grid h-full place-items-center bg-bg px-8">
        <div className="max-w-[420px] text-center">
          <h1 className="text-title font-semibold text-ink">{t("error.title")}</h1>
          <p className="selectable mt-2 text-control text-ink-2">{error}</p>
          <Button className="mt-5" onClick={() => void useApp.getState().attach()}>
            {t("common.retry")}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div data-tauri-drag-region className="grid h-full place-items-center bg-bg">
      <Spinner className="size-5" />
    </div>
  );
}

export function App() {
  const kind = windowKind() === "add" ? "add" : "settings";
  useAppearanceSync();
  useWindowMaterial();
  useWebViewAccelerators();
  useSecondaryPlumbing(kind);
  const status = useApp((s) => s.status);

  useEffect(() => {
    void useApp.getState().attach();
  }, []);
  // The window opens hidden and its content shows it; a failure to attach must show too.
  useEffect(() => {
    if (status === "error") void getCurrentWindow().show();
  }, [status]);

  return (
    <TooltipProvider>
      <ErrorBoundary resetKey={status}>
        {status === "ready" ? <Suspense fallback={null}>{kind === "add" ? <AddWindow /> : <SettingsWindow />}</Suspense> : <Attaching />}
      </ErrorBoundary>
      <ConfirmHost />
      <AppToaster />
    </TooltipProvider>
  );
}
