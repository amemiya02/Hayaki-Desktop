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
import { cn, fieldClass, IconButton, Kbd } from "@/components/ui";
import { t, tr, trLabel } from "@/lib/i18n";
import { chooseLanguage, LANGUAGES, languageTag, storedLanguage } from "@/lib/language";
import { setCoreLangs } from "@/lib/profiles";
import { tp } from "@/lib/strings/preferences";
import { ts } from "@/lib/strings/shell";

import { displayChord } from "./shortcuts";
import { isMainWindow, sendToMain, sendToWindow } from "./window-bridge";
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

/** Where `lib/language.ts` keeps the choice; null follows the system. */
const LANGUAGE_KEY = "hayaki.language";

/**
 * Switches the language from a window other than the main one: the core
 * restarts in it, the choice is stored, then the main window and this one
 * reload so every screen and the menu bar read the new strings. The main
 * window reloads only after the core has switched, or it would read the old
 * strings again.
 */
async function chooseLanguageEverywhere(code: string | null): Promise<void> {
  if (isMainWindow()) return chooseLanguage(code);
  const system = typeof navigator === "undefined" ? [] : [...navigator.languages];
  await setCoreLangs(code ? [languageTag(code)] : system.length > 0 ? system : ["en-US"]);
  try {
    if (code) localStorage.setItem(LANGUAGE_KEY, code);
    else localStorage.removeItem(LANGUAGE_KEY);
  } catch {
    // Without storage the choice lasts until the windows close.
  }
  await sendToMain({ kind: "language-changed" });
  // The Add window reloads too, unless it holds text (it then keeps the old strings until it closes).
  await sendToWindow("add", { kind: "language-changed" }).catch(() => undefined);
  location.reload();
}

export function LanguageRow() {
  const [language, setLanguage] = useState(storedLanguage() ?? "");
  const [changing, setChanging] = useState(false);

  const pick = async (code: string) => {
    setLanguage(code);
    setChanging(true);
    try {
      await chooseLanguageEverywhere(code || null);
    } catch (error) {
      setLanguage(storedLanguage() ?? "");
      setChanging(false);
      toast.error(ts("languageFailed"), { description: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <SettingsRow label={tr("preferences-language")} hint={ts("languageHint")} htmlFor="settings-language">
      <select
        id="settings-language"
        value={language}
        disabled={changing}
        onChange={(e) => void pick(e.target.value)}
        className={cn(fieldClass, "w-[240px] max-w-full")}
      >
        <option value="">{t("settings.system")}</option>
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.name}
          </option>
        ))}
      </select>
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
