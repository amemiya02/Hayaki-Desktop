// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The main window's own chords (full screen, zoom, undo and redo, Study Deck,
 * the command palette) and the Study Deck chooser they open.
 * `handleWindowChord` also serves keys forwarded from the Card page, which
 * never reach the window.
 */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";
import { toast } from "sonner";

import { isTyping, popupOpen } from "@/lib/dom";
import { useNav } from "@/lib/nav";
import { useApp } from "@/lib/session-store";

import { usePalette } from "./palette";
import { openStudyDeck, StudyDeckHost } from "./StudyDeck";
import { runRedo, runUndo } from "./undo";
import { chordAction, chordAppliesOnRoute, togglesPalette, type KeyLike } from "./window-keys";
import { zoom } from "./zoom";

export async function toggleFullscreen(): Promise<void> {
  try {
    const window = getCurrentWindow();
    await window.setFullscreen(!(await window.isFullscreen()));
  } catch (error) {
    toast.error(error instanceof Error ? error.message : String(error));
  }
}

/**
 * Runs the chord when it applies here and says whether it did. Study keeps
 * its own Undo (it rebuilds the queue); undo and redo run only on the screens
 * in `UNDO_ROUTES` and `REDO_ROUTES`.
 */
export function handleWindowChord(e: KeyLike, target: EventTarget | null = null): boolean {
  const action = chordAction(e);
  if (!action) return false;
  const route = useNav.getState().route.name;
  // Undo, redo, Study Deck and the palette need an open collection.
  const ready = useApp.getState().status === "ready";
  const typing = isTyping(target);
  const dialogOpen = !!document.querySelector("[role=dialog]");
  const blocked = typing || dialogOpen || !ready;
  switch (action) {
    case "fullscreen":
      void toggleFullscreen();
      return true;
    case "zoomIn":
      if (typing || route === "browse") return false;
      zoom("in");
      return true;
    case "zoomOut":
      if (typing || route === "browse") return false;
      zoom("out");
      return true;
    case "zoomReset":
      if (typing || route === "browse") return false;
      zoom("reset");
      return true;
    case "studyDeck":
      if (blocked || popupOpen() || route === "browse") return false;
      openStudyDeck();
      return true;
    case "undo":
      if (blocked || !chordAppliesOnRoute("undo", route)) return false;
      void runUndo();
      return true;
    case "redo":
      if (blocked || !chordAppliesOnRoute("redo", route)) return false;
      void runRedo();
      return true;
    case "palette":
      if (!ready || !togglesPalette(e, { route, typing, dialogOpen, paletteOpen: usePalette.getState().open })) return false;
      usePalette.getState().toggle();
      return true;
  }
}

export function WindowHost() {
  useEffect(() => {
    // Capture phase: Ctrl+Cmd+F must not also reach the toolbar's Ctrl+F.
    const listener = (e: KeyboardEvent) => {
      if (handleWindowChord(e, e.target)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  return <StudyDeckHost />;
}
