// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Settings ▸ General: the interface language and the main window's zoom, as
 * in Anki's Preferences ▸ User Interface. Full screen stays in the View menu
 * (⌃⌘F, F11): it acts on the window in front, which a Settings row cannot be.
 */
import { Minus, Plus, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { SettingsRow } from "@/components/settings";
import { ChoiceField, IconButton, Kbd } from "@/components/ui";
import { errorMessage } from "@/lib/dom";
import { t, tr, trLabel } from "@/lib/i18n";
import { chooseLanguage, LANGUAGES, storedLanguage } from "@/lib/language";
import { askAboutOpenWork } from "@/lib/replace-collection";
import { tp } from "@/lib/strings/preferences";
import { ts } from "@/lib/strings/shell";
import { preferencesSaved } from "@/screens/preferences/save";

import { menuTurn } from "./native-menu";
import { displayChord } from "./shortcuts";
import { onWindowMessage, sendToMain, sendToWindow, type SecondaryMessage } from "./window-bridge";
import { nextZoom, parseZoom, ZOOM_DEFAULT, ZOOM_MAX, ZOOM_MIN, type ZoomAction } from "./zoom";

/** A sentence followed by the chords that do it, in this platform's keys. */
function HintKeys({ text, chords }: { text: string; chords: string[] }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {text}
      {chords.map((chord) => (
        <Kbd key={chord}>{chord}</Kbd>
      ))}
    </span>
  );
}

/**
 * In the main window: switches the language Settings asks for, once the
 * person has answered for unsaved work here, which the reload would discard.
 * The windows reload only after the core has switched, or they would read the
 * old strings again.
 */
export async function chooseLanguageForSettings(code: string | null): Promise<void> {
  let changed = false;
  try {
    if (await askAboutOpenWork()) {
      await chooseLanguage(code);
      changed = true;
    }
  } catch (error) {
    toast.error(ts("languageFailed"), { description: errorMessage(error) });
  }
  const tell = (label: "settings" | "add", message: SecondaryMessage) => sendToWindow(label, message).catch(() => false);
  if (!changed) {
    await tell("settings", { kind: "language-kept" });
    return;
  }
  await tell("settings", { kind: "language-changed" });
  // The Add window reloads too, unless it holds text (it then keeps the old strings until it closes).
  await tell("add", { kind: "language-changed" });
  // What was changed in Settings just before is still on its way to the collection.
  await preferencesSaved();
  // Not under an open menu: the new page would ask for its menu bar while Tauri still waits for that menu.
  await menuTurn(async () => location.reload());
}

export function LanguageRow() {
  const [language, setLanguage] = useState(storedLanguage() ?? "");
  const [changing, setChanging] = useState(false);

  const showStored = () => {
    setLanguage(storedLanguage() ?? "");
    setChanging(false);
  };
  useEffect(() => onWindowMessage((message) => message.kind === "language-kept" && showStored()), []);

  const pick = async (code: string) => {
    setLanguage(code);
    setChanging(true);
    try {
      await sendToMain({ kind: "choose-language", code: code || null });
    } catch (error) {
      showStored();
      toast.error(ts("languageFailed"), { description: errorMessage(error) });
    }
  };

  return (
    <SettingsRow label={tr("preferences-language")} hint={ts("languageHint")} htmlFor="settings-language">
      <ChoiceField
        id="settings-language"
        label={tr("preferences-language")}
        value={language}
        disabled={changing}
        choices={[{ value: "", label: t("settings.system") }, ...LANGUAGES.map((l) => ({ value: l.code, label: l.name }))]}
        onChange={(code) => void pick(code)}
      />
    </SettingsRow>
  );
}

/** Where `shell/zoom.ts` keeps the main window's factor. */
const ZOOM_KEY = "hayaki.zoom";

function storedZoom(): number {
  try {
    return parseZoom(localStorage.getItem(ZOOM_KEY));
  } catch {
    return ZOOM_DEFAULT;
  }
}

/**
 * The main window's zoom, as Anki's is: this window keeps its own size, and
 * the steps are sent to the main window, which applies and stores them. The
 * factor is read again when this window comes forward, since the View menu
 * changes it too.
 */
export function ZoomRow() {
  const [factor, setFactor] = useState(storedZoom);

  useEffect(() => {
    const reread = () => setFactor(storedZoom());
    const onStorage = (e: StorageEvent) => {
      if (e.key === ZOOM_KEY || e.key === null) reread();
    };
    window.addEventListener("focus", reread);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("focus", reread);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const step = (action: ZoomAction) => {
    setFactor((f) => nextZoom(f, action));
    sendToMain({ kind: "zoom", action }).catch((error: unknown) => {
      setFactor(storedZoom());
      toast.error(error instanceof Error ? error.message : String(error));
    });
  };

  return (
    <SettingsRow label={ts("zoom")} hint={<HintKeys text={tp("zoomHint")} chords={["Ctrl+=", "Ctrl+-", "Ctrl+0"].map((c) => displayChord(c))} />}>
      <div className="flex shrink-0 items-center gap-1">
        <IconButton size="sm" label={trLabel("qt-accel-zoom-out")} disabled={factor <= ZOOM_MIN} onClick={() => step("out")}>
          <Minus />
        </IconButton>
        <span className="w-12 text-center text-control tabular-nums text-ink" aria-live="polite">
          {Math.round(factor * 100)}%
        </span>
        <IconButton size="sm" label={trLabel("qt-accel-zoom-in")} disabled={factor >= ZOOM_MAX} onClick={() => step("in")}>
          <Plus />
        </IconButton>
        <IconButton size="sm" label={trLabel("qt-accel-reset-zoom")} disabled={factor === ZOOM_DEFAULT} onClick={() => step("reset")}>
          <RotateCcw />
        </IconButton>
      </div>
    </SettingsRow>
  );
}
