// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The Add window (DESIGN.md › Layout): Anki's Add dialog
 * as a window of its own, one instance, titled "Add". It shows once the
 * editor is ready, remembers its frame, asks before closing over typed text,
 * opens Image Occlusion in place, and takes Notes to start from and Deck or
 * Note Type presets from the other windows. When another window switches the
 * language or replaces the collection it starts over, unless that would lose
 * what was typed.
 */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ChevronLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { confirm } from "@/components/confirm";
import { ToolbarButton } from "@/components/toolbar";
import { isComposing } from "@/lib/dom";
import { tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { ts } from "@/lib/strings/shell";
import type { ImageOcclusionScreen } from "@/screens/image-occlusion";
import { announceAddKept, onCollectionReset, onWindowMessage, windowParam } from "@/shell/window-bridge";
import { restoreFrame, trackFrame } from "@/shell/window-frame";

import { AddScreen } from "./AddScreen";
import { queueAddRequest } from "./prefill";
import { parseId, receiveAddRequests, type AddPreset, type AddRequest } from "./requests";
import { ToolbarSpace, WindowToolbar } from "./toolbar";

/** A slow start never leaves the window invisible for longer than this. */
const SHOW_AT_LATEST_MS = 1500;

function presetOf(deck: unknown, notetype: unknown): AddRequest | null {
  const preset: AddPreset = {};
  const deckId = parseId(deck);
  const notetypeId = parseId(notetype);
  if (deckId !== undefined) preset.deckId = deckId;
  if (notetypeId !== undefined) preset.notetypeId = notetypeId;
  return preset.deckId === undefined && preset.notetypeId === undefined ? null : { kind: "preset", preset };
}

let startPresetTaken = false;

/** `?deck=&notetype=` from the opener, queued before the Add screen first looks. */
function queueStartPreset(): void {
  if (startPresetTaken) return;
  startPresetTaken = true;
  const preset = presetOf(windowParam("deck"), windowParam("notetype"));
  if (preset) queueAddRequest(preset);
}

/** Asks the window to close; the close guard below decides. */
function closeWindow(): void {
  void getCurrentWindow()
    .close()
    .catch(() => undefined);
}

const inImageOcclusion = () => useNav.getState().route.name === "image-occlusion";

/** Leaves Image Occlusion through its own discard question; resolves whether it left. */
function leaveImageOcclusion(): Promise<boolean> {
  return useNav.getState().backAsking();
}

export function AddWindow() {
  useState(queueStartPreset);

  const route = useNav((s) => s.route);
  const io = route.name === "image-occlusion";
  const dirty = useRef(false);
  /** Set while closing asks a question (Image Occlusion's or the fields'). */
  const asking = useRef(false);

  // This window's navigation starts at Add, so Image Occlusion's Back returns here.
  useEffect(() => {
    const { route: start } = useNav.getState();
    if (start.name !== "add" && start.name !== "image-occlusion") useNav.setState({ route: { name: "add" }, history: [] });
  }, []);

  useEffect(() => {
    void getCurrentWindow()
      .setTitle(tr("actions-add"))
      .catch(() => undefined);
  }, []);

  // Notes to start from and presets, from the other windows.
  useEffect(() => {
    const take = (request: AddRequest) => {
      queueAddRequest(request);
      // The request is about the fields: Image Occlusion steps back (asking first if it holds work).
      if (useNav.getState().route.name === "image-occlusion") useNav.getState().back();
    };
    const stopRequests = receiveAddRequests(take);
    const stopMessages = onWindowMessage((message) => {
      if (message.kind !== "add-preset") return;
      const preset = presetOf(message.deckId, message.notetypeId);
      if (preset) take(preset);
    });
    return () => {
      stopRequests();
      stopMessages();
    };
  }, []);

  // Created hidden: shown where it last was, once the editor has rendered.
  const shown = useRef(false);
  const reveal = useCallback(() => {
    if (shown.current) return;
    shown.current = true;
    const win = getCurrentWindow();
    void (async () => {
      await restoreFrame();
      await win.show();
      await win.setFocus();
    })().catch(() => undefined);
  }, []);
  useEffect(() => {
    const timer = setTimeout(reveal, SHOW_AT_LATEST_MS);
    return () => clearTimeout(timer);
  }, [reveal]);
  useEffect(() => trackFrame(), []);

  // Closing over typed text asks first, in Anki's words. Image Occlusion asks about its drawing
  // first; the window closes, or says it was kept (the main window waits on that), only once
  // every question has its answer.
  useEffect(() => {
    const win = getCurrentWindow();
    const stop = win.onCloseRequested(async (event) => {
      event.preventDefault();
      if (asking.current) return;
      asking.current = true;
      try {
        if (inImageOcclusion() && !(await leaveImageOcclusion())) {
          announceAddKept();
          return;
        }
        if (dirty.current) {
          const discard = await confirm({
            title: tr("adding-discard-current-input"),
            message: "",
            confirm: tr("actions-discard"),
            danger: true,
          });
          if (!discard) {
            announceAddKept();
            return;
          }
        }
        await win.destroy();
      } finally {
        asking.current = false;
      }
    });
    return () => void stop.then((unlisten) => unlisten()).catch(() => undefined);
  }, []);

  // Another window switched the language, or replaced the collection (a full sync, a .colpkg
  // import, a restore; the queries are cleared already): start over to read it. Typed text, a
  // drawing in Image Occlusion or a question being answered keep the window as it is; the
  // Add screen then checks its Note Type and Deck against the new collection itself.
  useEffect(() => {
    const restart = () => {
      if (dirty.current || asking.current || inImageOcclusion()) return;
      location.reload();
    };
    const stopMessages = onWindowMessage((message) => {
      if (message.kind === "language-changed") restart();
    });
    const stopReset = onCollectionReset(restart);
    return () => {
      stopMessages();
      stopReset();
    };
  }, []);

  // ⌘W (Ctrl+W) closes the window; ⌘[ (Ctrl+[) returns from Image Occlusion, as Back does in the main window.
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || isComposing(e)) return;
      if (document.querySelector("[role=dialog]")) return;
      if (e.code === "KeyW") {
        e.preventDefault();
        closeWindow();
      } else if (e.code === "BracketLeft" && useNav.getState().route.name === "image-occlusion") {
        e.preventDefault();
        useNav.getState().back();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // The mask editor loads with the first image; most Notes are typed. Not lazy(): React holds
  // back what follows an empty fallback for 300 ms.
  const [MaskScreen, setMaskScreen] = useState<typeof ImageOcclusionScreen | null>(null);
  useEffect(() => {
    if (io) void import("@/screens/image-occlusion").then((m) => setMaskScreen(() => m.ImageOcclusionScreen));
  }, [io]);

  const onDirtyChange = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg">
      {/* Kept while Image Occlusion is open, so what was typed is still there on return. */}
      <div className={io ? "hidden" : "flex min-h-0 flex-1 flex-col"}>
        <AddScreen active={!io} onReady={reveal} onDirtyChange={onDirtyChange} onClose={closeWindow} />
      </div>
      {route.name === "image-occlusion" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <WindowToolbar>
            <ToolbarButton iconOnly label={ts("back")} keys="Ctrl+[" onClick={() => useNav.getState().back()}>
              <ChevronLeft />
            </ToolbarButton>
            <h1 data-tauri-drag-region className="min-w-0 truncate px-1 text-title font-semibold text-ink">
              {tr("notetypes-image-occlusion-name")}
            </h1>
            <ToolbarSpace />
          </WindowToolbar>
          <div className="min-h-0 flex-1">{MaskScreen && <MaskScreen mode={route.mode} />}</div>
        </div>
      )}
    </div>
  );
}
