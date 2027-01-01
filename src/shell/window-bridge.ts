// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Hayaki's windows (DESIGN.md › Layout). The main window holds
 * the sidebar, Decks, Study and Browse; Settings and Add are windows of their
 * own. Every window talks to the same Anki core, which keeps the collection
 * open; this module carries what the windows must tell each other:
 *
 * - collection changes, so every window's queries refresh;
 * - preference changes, so a Theme picked in Settings repaints every window;
 * - requests a secondary window cannot serve itself (sync, switching profile,
 *   showing a screen of the main window), which the main window runs.
 */
import { emit, emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { toast } from "sonner";
import { fromBinary, toBinary } from "@bufbuild/protobuf";

import { OpChangesSchema, type OpChanges } from "@/lib/anki/proto/anki/collection_pb";
import { announceRemoteChanges, setChangeBroadcaster } from "@/lib/anki/transport";
import type { Route } from "@/lib/nav";
import { applyRemotePrefs, clampSidebarWidth, persistedPrefs, PREFS_STORAGE_KEY, usePrefs, type PersistedPrefs } from "@/lib/prefs";
import { onQueriesReset, rereadCollection } from "@/lib/queries";
import type { PreferenceChange } from "@/screens/preferences/model";

export type WindowKind = "main" | "settings" | "add";

export type SettingsPane = "general" | "study" | "editing" | "sync" | "backups" | "profiles" | "advanced";

/** Which window this document is, from the `window` query parameter its creator set. */
export function windowKind(): WindowKind {
  const kind = new URLSearchParams(window.location.search).get("window");
  return kind === "settings" || kind === "add" ? kind : "main";
}

export function isMainWindow(): boolean {
  return windowKind() === "main";
}

/** The query parameters a window was opened with, such as the Settings pane to show. */
export function windowParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

/* ------------------------------ Opening windows ------------------------------ */

const MAC = typeof navigator !== "undefined" && /Mac OS X|Macintosh/i.test(navigator.userAgent);

async function focusExisting(label: string, message?: SecondaryMessage): Promise<boolean> {
  const existing = await WebviewWindow.getByLabel(label);
  if (!existing) return false;
  if (message) await emitTo(label, SECONDARY_EVENT, message);
  // A window still starting shows itself once it is laid out; showing it now would flash it empty.
  if (!(await existing.isVisible().catch(() => true))) return true;
  await existing.unminimize().catch(() => undefined);
  await existing.setFocus();
  return true;
}

/** One opening at a time per window, so a held key or a double click does not try to create it twice. */
const opening = new Map<string, Promise<void>>();
function once(label: string, open: () => Promise<void>): Promise<void> {
  const running = opening.get(label);
  if (running) return running;
  // Never rejects: a window that cannot open says so, wherever it was asked for.
  const started = open()
    .catch((error: unknown) => void toast.error(error instanceof Error ? error.message : String(error)))
    .finally(() => opening.delete(label));
  opening.set(label, started);
  return started;
}

function created(window: WebviewWindow): Promise<void> {
  return new Promise((resolve, reject) => {
    void window.once("tauri://created", () => resolve());
    void window.once("tauri://error", (event) => reject(new Error(String(event.payload))));
  });
}

/** Opens the Settings window (⌘,) at a pane, or brings it forward. One instance. */
export function openSettingsWindow(pane?: SettingsPane): Promise<void> {
  return once("settings", () => openSettings(pane));
}

async function openSettings(pane?: SettingsPane): Promise<void> {
  if (await focusExisting("settings", pane ? { kind: "settings-pane", pane } : undefined)) return;
  const query = new URLSearchParams({ window: "settings" });
  if (pane) query.set("pane", pane);
  const window = new WebviewWindow("settings", {
    url: `index.html?${query}`,
    title: "",
    width: 680,
    height: 560,
    minWidth: 680,
    minHeight: 360,
    resizable: false,
    minimizable: false,
    maximizable: false,
    center: true,
    visible: false,
    dragDropEnabled: false,
    ...(MAC ? { titleBarStyle: "overlay" as const, hiddenTitle: false } : {}),
  });
  await created(window);
}

/** Opens the Add window (⌘N, A), or brings it forward. One instance, as in Anki. */
export function openAddWindow(): Promise<void> {
  return once("add", openAdd);
}

async function openAdd(): Promise<void> {
  if (await focusExisting("add")) return;
  const window = new WebviewWindow("add", {
    url: "index.html?window=add",
    title: "",
    width: 720,
    height: 640,
    minWidth: 520,
    minHeight: 420,
    center: true,
    visible: false,
    dragDropEnabled: true,
    ...(MAC ? { titleBarStyle: "overlay" as const, hiddenTitle: true, trafficLightPosition: { x: 20, y: 26 } as never } : {}),
  });
  await created(window);
}

const ADD_KEPT_EVENT = "hayaki://add-kept";

/** In the Add window: the person chose to keep typed text rather than close. */
export function announceAddKept(): void {
  void emit(ADD_KEPT_EVENT, {});
}

/**
 * Closes Settings and Add, for example before the profile closes. The Add
 * window asks before it drops typed text; resolves false when the person
 * keeps it.
 */
export async function closeSecondaryWindows(): Promise<boolean> {
  // Add first: if the person keeps its text, nothing closes, Settings included.
  if (!(await closeAddWindow())) return false;
  const settings = await WebviewWindow.getByLabel("settings");
  await settings?.destroy().catch(() => undefined);
  return true;
}

async function closeAddWindow(): Promise<boolean> {
  const add = await WebviewWindow.getByLabel("add");
  if (!add) return true;
  const stops: Promise<() => void>[] = [];
  const outcome = new Promise<boolean>((resolve) => {
    stops.push(add.once("tauri://destroyed", () => resolve(true)));
    stops.push(listen(ADD_KEPT_EVENT, () => resolve(false)));
  });
  await Promise.all(stops).catch(() => undefined);
  // Its question is a sheet on that window: bring it forward so it can be seen and answered.
  await add.unminimize().catch(() => undefined);
  await add.setFocus().catch(() => undefined);
  await add.close().catch(() => undefined);
  // A window with nothing to keep is gone at once; one that asks waits for the answer.
  const result = await Promise.race([outcome, WebviewWindow.getByLabel("add").then((w) => (w ? outcome : true))]);
  for (const stop of stops) void stop.then((off) => off()).catch(() => undefined);
  return result;
}

/* ------------------------------ Messages ------------------------------ */

/** What a secondary window asks the main window to do. */
export type MainMessage =
  | { kind: "navigate"; route: Route }
  | { kind: "sync" }
  | { kind: "switch-profile" }
  | { kind: "open-profile"; id: string }
  | { kind: "import" }
  | { kind: "check-database" }
  | { kind: "check-media" }
  | { kind: "empty-cards" }
  | { kind: "backups" }
  | { kind: "restore-backup"; path: string }
  | { kind: "export"; deckId?: string | null }
  // From Settings (src/screens/settings): what only the main window holds.
  | { kind: "zoom"; action: "in" | "out" | "reset" }
  | { kind: "choose-language"; code: string | null }
  | { kind: "profiles-changed" }
  | { kind: "set-preference"; change: PreferenceChange }
  | { kind: "sync-prefs"; prefs: { autoSync?: boolean; syncMedia?: boolean } }
  | { kind: "sign-out" }
  | { kind: "media-log" }
  | { kind: "install-update" }
  | { kind: "set-data-folder"; path: string | null };

/** What the main window tells a secondary window. */
export type SecondaryMessage =
  | { kind: "settings-pane"; pane: SettingsPane }
  // The answer to `set-preference`; `error` says why the collection did not take it.
  | { kind: "preference-saved"; error: string | null }
  | { kind: "add-preset"; deckId?: string; notetypeId?: string }
  // The interface language changed: reload to read the new strings (the Add window only when it holds no text).
  | { kind: "language-changed" }
  // The answer to `choose-language` when it did not: unsaved work was kept, or the core failed.
  | { kind: "language-kept" };

const MAIN_EVENT = "hayaki://to-main";
const SECONDARY_EVENT = "hayaki://to-window";
const CHANGES_EVENT = "hayaki://changes";
const RESET_EVENT = "hayaki://collection-reset";
const resetHandlers = new Set<() => void>();

/** In a secondary window: runs after another window replaced the collection. Returns the unsubscribe function. */
export function onCollectionReset(handler: () => void): () => void {
  resetHandlers.add(handler);
  return () => resetHandlers.delete(handler);
}
const PREFS_EVENT = "hayaki://prefs";

/** Routes carry bigint ids, which events cannot; they travel as tagged strings. */
function encode(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_, v) => (typeof v === "bigint" ? { $bigint: v.toString() } : v)));
}

function decode<T>(value: unknown): T {
  return JSON.parse(JSON.stringify(value), (_, v) =>
    v && typeof v === "object" && typeof (v as { $bigint?: unknown }).$bigint === "string" ? BigInt((v as { $bigint: string }).$bigint) : v,
  ) as T;
}

/** Sends a request to the main window, which runs it and comes forward. */
export async function sendToMain(message: MainMessage): Promise<void> {
  await emitTo("main", MAIN_EVENT, encode(message));
}

/** Requests that show something in the main window, which then comes forward. The rest run behind the asking window. */
const SHOWS_IN_MAIN = new Set<MainMessage["kind"]>([
  "navigate",
  "sync",
  "switch-profile",
  "open-profile",
  "import",
  "check-database",
  "check-media",
  "empty-cards",
  "backups",
  "restore-backup",
  "export",
  "choose-language",
  "media-log",
  "install-update",
  "set-data-folder",
]);

/** In the main window: runs requests from the other windows. Returns the unsubscribe function. */
export function onMainMessage(handler: (message: MainMessage) => void): () => void {
  const unlisten = listen<unknown>(MAIN_EVENT, (event) => {
    const message = decode<MainMessage>(event.payload);
    if (SHOWS_IN_MAIN.has(message.kind)) void getCurrentWindow().setFocus().catch(() => undefined);
    handler(message);
  }, { target: { kind: "WebviewWindow", label: "main" } });
  return () => void unlisten.then((stop) => stop());
}

/** Tells a secondary window something, if it is open. Resolves whether it is. */
export async function sendToWindow(label: "settings" | "add", message: SecondaryMessage): Promise<boolean> {
  if (!(await WebviewWindow.getByLabel(label))) return false;
  await emitTo(label, SECONDARY_EVENT, message);
  return true;
}

/** In a secondary window: receives what the main window tells it. */
export function onWindowMessage(handler: (message: SecondaryMessage) => void): () => void {
  const label = getCurrentWindow().label;
  const unlisten = listen<unknown>(SECONDARY_EVENT, (event) => handler(decode<SecondaryMessage>(event.payload)), {
    target: { kind: "WebviewWindow", label },
  });
  return () => void unlisten.then((stop) => stop());
}

/* ------------------------------ Shared state ------------------------------ */

let started = false;

/**
 * Starts sharing collection and preference changes with the other windows.
 * Every window calls it once at start.
 */
export function shareStateAcrossWindows(): void {
  if (started) return;
  started = true;
  const self = getCurrentWindow().label;

  // Collection changes: each window announces what it changed; the others
  // run their own listeners (queries refresh) without announcing again.
  setChangeBroadcaster((changes: OpChanges, origin?: string) => {
    void emit(CHANGES_EVENT, { from: self, origin, bytes: Array.from(toBinary(OpChangesSchema, changes)) });
  });
  void listen<{ from: string; origin?: string; bytes: number[] }>(CHANGES_EVENT, (event) => {
    if (event.payload.from === self) return;
    announceRemoteChanges(fromBinary(OpChangesSchema, new Uint8Array(event.payload.bytes)), event.payload.origin);
  });

  // A collection replaced (full sync, a .colpkg import, a restore): every window reads it again.
  onQueriesReset(() => void emit(RESET_EVENT, { from: self }));
  void listen<{ from: string }>(RESET_EVENT, (event) => {
    if (event.payload.from === self) return;
    rereadCollection();
    for (const handler of resetHandlers) handler();
  });

  // Preferences (Theme, Appearance, sidebar) live in local storage, which the
  // windows share; changes also travel on the event so other windows repaint
  // at once instead of racing localStorage replication, and a storage event
  // catches anything written before the listener attached.
  let applying = false;
  const applyRemote = (incoming: Partial<PersistedPrefs>) => {
    applying = true;
    try {
      applyRemotePrefs(incoming);
    } finally {
      applying = false;
    }
  };
  usePrefs.subscribe((state, prev) => {
    if (applying) return;
    const next = persistedPrefs(state);
    if (matchesPrefs(persistedPrefs(prev), next)) return;
    void emit(PREFS_EVENT, { from: self, prefs: next });
  });
  void listen<{ from: string; prefs?: Partial<PersistedPrefs> }>(PREFS_EVENT, (event) => {
    if (event.payload.from === self) return;
    if (event.payload.prefs) {
      applyRemote(event.payload.prefs);
      return;
    }
    applying = true;
    void Promise.resolve(usePrefs.persist.rehydrate()).finally(() => {
      applying = false;
    });
  });
  if (typeof window !== "undefined") {
    window.addEventListener("storage", (event) => {
      if (event.key !== PREFS_STORAGE_KEY && event.key !== null) return;
      const next = parseStoredPrefs(event.newValue);
      if (!next) return;
      const current = persistedPrefs(usePrefs.getState());
      const before = event.oldValue === null ? persistedPrefs(usePrefs.getInitialState()) : parseStoredPrefs(event.oldValue);
      if (before && !matchesPrefs(before, current)) return;
      applyRemote(next);
    });
  }
}

function parseStoredPrefs(raw: string | null): Partial<PersistedPrefs> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { state?: unknown };
    if (parsed && typeof parsed.state === "object" && parsed.state !== null) return parsed.state as Partial<PersistedPrefs>;
  } catch {
    // Damaged storage is ignored.
  }
  return null;
}

function matchesPrefs(candidate: Partial<PersistedPrefs>, current: PersistedPrefs): boolean {
  if (candidate.theme !== undefined && candidate.theme !== current.theme) return false;
  if (candidate.appearance !== undefined && candidate.appearance !== current.appearance) return false;
  if (candidate.sidebarWidth !== undefined && clampSidebarWidth(candidate.sidebarWidth) !== current.sidebarWidth) return false;
  if (candidate.sidebarCollapsed !== undefined && candidate.sidebarCollapsed !== current.sidebarCollapsed) return false;
  if (candidate.autoCheckUpdates !== undefined && candidate.autoCheckUpdates !== current.autoCheckUpdates) return false;
  return true;
}

/* ------------------------------ Edit commands ------------------------------ */

const EDIT_EVENT = "hayaki://edit";

export type EditCommand = "undo" | "redo" | "find";

/**
 * The menu bar's scripts run in the main window. When another window is key,
 * Undo, Redo and Find belong to it: the command goes to every window and the
 * one with focus carries it out.
 */
export async function forwardEditCommand(command: EditCommand): Promise<void> {
  await emit(EDIT_EVENT, { command });
}

/** In a secondary window: runs the menu's edit commands while it has focus. */
export function onEditCommand(handler: (command: EditCommand) => void): () => void {
  const unlisten = listen<{ command: EditCommand }>(EDIT_EVENT, (event) => {
    if (document.hasFocus()) handler(event.payload.command);
  });
  return () => void unlisten.then((stop) => stop());
}
