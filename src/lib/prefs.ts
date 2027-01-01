// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Interface preferences kept on this computer (not synced with the collection). */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { create } from "zustand";
import { persist, type PersistStorage, type StorageValue } from "zustand/middleware";

import { themeColors, themes, type Appearance, type ResolvedAppearance, type ThemeId } from "./themes";

export const PREFS_STORAGE_KEY = "hayaki.prefs";

/** The sidebar's width range in pixels, and its default. */
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 380;
export const SIDEBAR_DEFAULT = 248;

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_DEFAULT;
  return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width)));
}

export interface PersistedPrefs {
  theme: ThemeId;
  appearance: Appearance;
  /** Width of the sidebar in pixels while it is shown. */
  sidebarWidth: number;
  /** The sidebar is hidden (Ctrl+\); its width is kept for when it returns. */
  sidebarCollapsed: boolean;
  /** Look for a newer Hayaki once after launch. */
  autoCheckUpdates: boolean;
}

interface Prefs extends PersistedPrefs {
  setTheme(theme: ThemeId): void;
  setAppearance(appearance: Appearance): void;
  setSidebarWidth(width: number): void;
  toggleSidebar(): void;
  set<K extends keyof Prefs>(key: K, value: Prefs[K]): void;
}

const APPEARANCES = new Set<Appearance>(["system", "light", "dark", "black"]);

function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && Object.hasOwn(themes, value);
}

function isAppearance(value: unknown): value is Appearance {
  return typeof value === "string" && APPEARANCES.has(value as Appearance);
}

export function persistedPrefs(state: PersistedPrefs): PersistedPrefs {
  return {
    theme: state.theme,
    appearance: state.appearance,
    sidebarWidth: state.sidebarWidth,
    sidebarCollapsed: state.sidebarCollapsed,
    autoCheckUpdates: state.autoCheckUpdates,
  };
}

let suppressPersist = false;

function browserStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

const prefsStorage: PersistStorage<PersistedPrefs> = {
  getItem: (name) => {
    try {
      const raw = browserStorage()?.getItem(name) ?? null;
      return raw === null ? null : (JSON.parse(raw) as StorageValue<PersistedPrefs>);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    if (suppressPersist) return;
    try {
      browserStorage()?.setItem(name, JSON.stringify(value));
    } catch {
      // Storage unavailable (private mode or quota).
    }
  },
  removeItem: (name) => {
    if (suppressPersist) return;
    try {
      browserStorage()?.removeItem(name);
    } catch {
      // Storage unavailable.
    }
  },
};

export const usePrefs = create<Prefs>()(
  persist<Prefs, [], [], PersistedPrefs>(
    (set) => ({
      theme: "hayaki",
      appearance: "system",
      sidebarWidth: SIDEBAR_DEFAULT,
      sidebarCollapsed: false,
      autoCheckUpdates: true,
      setTheme: (theme) => set({ theme }),
      setAppearance: (appearance) => set({ appearance }),
      setSidebarWidth: (width) => set({ sidebarWidth: clampSidebarWidth(width) }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      set: (key, value) => set({ [key]: value } as Partial<Prefs>),
    }),
    {
      name: PREFS_STORAGE_KEY,
      version: 2,
      storage: prefsStorage,
      partialize: persistedPrefs,
      // Version 1 stored 0 for a collapsed sidebar.
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as Partial<PersistedPrefs>;
        if (version < 2) {
          const width = state.sidebarWidth ?? SIDEBAR_DEFAULT;
          return { ...state, sidebarCollapsed: width === 0, sidebarWidth: width === 0 ? SIDEBAR_DEFAULT : clampSidebarWidth(width) } as PersistedPrefs;
        }
        return state as PersistedPrefs;
      },
    },
  ),
);

/** Applies preferences broadcast from another window without rewriting shared localStorage. */
export function applyRemotePrefs(next: Partial<PersistedPrefs>): void {
  const current = usePrefs.getState();
  const patch: Partial<PersistedPrefs> = {};
  if (isThemeId(next.theme) && next.theme !== current.theme) patch.theme = next.theme;
  if (isAppearance(next.appearance) && next.appearance !== current.appearance) patch.appearance = next.appearance;
  if (typeof next.sidebarWidth === "number") {
    const width = clampSidebarWidth(next.sidebarWidth);
    if (width !== current.sidebarWidth) patch.sidebarWidth = width;
  }
  if (typeof next.sidebarCollapsed === "boolean" && next.sidebarCollapsed !== current.sidebarCollapsed) {
    patch.sidebarCollapsed = next.sidebarCollapsed;
  }
  if (typeof next.autoCheckUpdates === "boolean" && next.autoCheckUpdates !== current.autoCheckUpdates) {
    patch.autoCheckUpdates = next.autoCheckUpdates;
  }
  if (Object.keys(patch).length === 0) return;
  suppressPersist = true;
  try {
    usePrefs.setState(patch);
  } finally {
    suppressPersist = false;
  }
}

// Lazy, so this module also loads outside a browser (tests).
let query: MediaQueryList | null = null;
let queryOwner: Window["matchMedia"] | null = null;
let queryListening = false;
let nativeSystemTheme: "light" | "dark" | null = null;
let reconcilingNative = false;
const systemListeners = new Set<() => void>();

function notifySystemListeners(): void {
  for (const listener of systemListeners) listener();
}

function onMediaChange(): void {
  nativeSystemTheme = null;
  notifySystemListeners();
}

function darkQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || !window.matchMedia) return null;
  if (!query || queryOwner !== window.matchMedia) {
    query?.removeEventListener("change", onMediaChange);
    queryOwner = window.matchMedia;
    query = window.matchMedia("(prefers-color-scheme: dark)");
    queryListening = false;
  }
  if (!queryListening && systemListeners.size > 0) {
    query.addEventListener("change", onMediaChange);
    queryListening = true;
  }
  return query;
}

export function resolveAppearance(appearance: Appearance): ResolvedAppearance {
  if (appearance === "system") return nativeSystemTheme ?? (darkQuery()?.matches ? "dark" : "light");
  return appearance;
}

/** The colours handed to the card page for its frame (never its content). */
export function cardFrameVars(theme: ThemeId, resolved: ResolvedAppearance): Record<string, string> {
  const colors = themeColors(theme, resolved);
  return { "--canvas": colors.canvas, "--fg": colors.ink, "--accent": colors.accent };
}

function applyDocumentAppearance(theme: ThemeId, resolved: ResolvedAppearance): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.appearance = resolved;
  root.classList.toggle("dark", resolved !== "light");
}

let applySeq = 0;

/** Applies Theme and Appearance to the document and the window frame. */
export function applyAppearance(theme: ThemeId, appearance: Appearance): ResolvedAppearance {
  if (appearance !== "system") nativeSystemTheme = null;
  const resolved = resolveAppearance(appearance);
  applyDocumentAppearance(theme, resolved);
  if (reconcilingNative) return resolved;
  const seq = ++applySeq;
  try {
    const win = getCurrentWindow();
    void win
      .setTheme(appearance === "system" ? null : resolved === "light" ? "light" : "dark")
      .then(() => (appearance === "system" ? win.theme() : null))
      .then((native) => {
        if (seq !== applySeq || appearance !== "system") return;
        if (native !== "light" && native !== "dark") return;
        if (native === resolveAppearance("system")) return;
        nativeSystemTheme = native;
        applyDocumentAppearance(theme, native);
        reconcilingNative = true;
        try {
          notifySystemListeners();
        } finally {
          reconcilingNative = false;
        }
      })
      .catch(() => undefined);
  } catch {
    // Outside Tauri (tests or browser preview).
  }
  return resolved;
}

export function watchSystemAppearance(onChange: () => void): () => void {
  systemListeners.add(onChange);
  darkQuery();
  return () => {
    systemListeners.delete(onChange);
    if (systemListeners.size === 0 && queryListening) {
      query?.removeEventListener("change", onMediaChange);
      queryListening = false;
    }
  };
}
