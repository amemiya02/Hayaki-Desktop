// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The menu bar (DESIGN.md › Navigation): every command, named as Anki names
 * it, in the system's menu bar on macOS and behind the toolbar's ⋯ button on
 * Windows and Linux. One table serves both.
 *
 * Accelerators carry a modifier only. A bare key (Study's 1–4, Anki's D, B,
 * T) would be a key equivalent that fires before text fields and input
 * methods see the key, so those stay page keys and the menu items that run
 * them send the key to the screen (synthetic-keys.ts). The page sees a key
 * equivalent first (WebKit) and the menu runs only what the page left alone.
 */
import { Menu, Submenu } from "@tauri-apps/api/menu";
import { MoreHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { t, tr, trLabel } from "@/lib/i18n";
import { importPackage } from "@/lib/import";
import { useNav } from "@/lib/nav";
import { usePrefs } from "@/lib/prefs";
import { findDeck, leafName, useCurrentDeck, useDeckTree } from "@/lib/queries";
import { useApp } from "@/lib/session-store";
import { useSession } from "@/lib/study/session";
import { tp } from "@/lib/strings/plugins";
import { ts } from "@/lib/strings/shell";
import { useSync } from "@/lib/sync";
import { useUpdates } from "@/lib/updates";
import { deckActions } from "@/screens/Decks";
import { openCustomStudy, openFilteredDeck } from "@/screens/filtered";

import { openBackup } from "./Backups";
import { useExport } from "./ExportDialog";
import { openManual } from "./help";
import { menuTurn, toOptions, type NativeItem } from "./native-menu";
import { inspectorVisible, useShell } from "./shell-state";
import { useShortcutsSheet } from "./ShortcutsSheet";
import { openStudyDeck } from "./StudyDeck";
import { editInFocusedField, pressChord } from "./synthetic-keys";
import { checkDatabase, checkMedia, createBackup, emptyCards } from "./Tools";
import { ToolbarMenuButton } from "./toolbar-parts";
import { redoLabel, undoLabel, useUndoStatus } from "./undo";
import { forwardEditCommand, openAddWindow, openSettingsWindow, type EditCommand } from "./window-bridge";
import { toggleFullscreen } from "./WindowHost";
import { zoom } from "./zoom";

const MAC = typeof navigator !== "undefined" && /Mac OS X|Macintosh/i.test(navigator.userAgent);

/** Rust routes this id through the lifecycle, so Quit syncs on close first (src-tauri/src/lib.rs). */
export const QUIT_ID = "hayaki-quit";

const FLAG_KEYS = [
  "actions-flag-red",
  "actions-flag-orange",
  "actions-flag-green",
  "actions-flag-blue",
  "actions-flag-pink",
  "actions-flag-turquoise",
  "actions-flag-purple",
] as const;

function fail(error: unknown) {
  toast.error(error instanceof Error ? error.message : String(error));
}

/** Runs an edit command in whichever window has focus. */
function editCommand(command: EditCommand): void {
  if (!document.hasFocus()) {
    void forwardEditCommand(command);
    return;
  }
  if (command !== "find" && editInFocusedField(command)) return;
  pressChord(command === "undo" ? "Ctrl+Z" : command === "redo" ? "Ctrl+Shift+Z" : "Ctrl+F");
}

interface MenuState {
  route: ReturnType<typeof useNav.getState>["route"];
  undo: string;
  redo: string;
  sidebarHidden: boolean;
  inspectorShown: boolean;
  cardUp: boolean;
  deck: Parameters<typeof deckActions>[0] | undefined;
  syncing: boolean;
}

/**
 * Whether Study has a Card up. It has one while an answer is saved and the
 * next Card is read, so that answering leaves the menu bar as it is.
 */
export function studyHasCard(route: MenuState["route"]["name"], phase: ReturnType<typeof useSession.getState>["phase"]): boolean {
  return route === "study" && phase !== "finished" && phase !== "timebox";
}

/** The menus, in menu bar order. `appMenu` is macOS's application menu, folded into File and Help elsewhere. */
export function buildMenus(state: MenuState): { appMenu: NativeItem[]; menus: { label: string; items: NativeItem[] }[] } {
  const { route, deck } = state;
  const go = useNav.getState().go;
  const studying = route.name === "study";
  const browsing = route.name === "browse";
  const onCard = state.cardUp || browsing;
  /** A Card command: Study's key while studying, Browse's chord in Browse. */
  const card = (studyKey: string | null, browseKey: string | null) => () => pressChord((studying ? studyKey : browseKey) ?? "");
  const onSide = (side: "question" | "answer", key: string) => () => {
    if (useSession.getState().phase === side) pressChord(key);
  };
  const cardEnabled = (studyKey: string | null, browseKey: string | null) => onCard && !!(studying ? studyKey : browseKey);

  const appMenu: NativeItem[] = [
    { label: ts("about"), id: "hayaki-about", run: () => void openSettingsWindow("general") },
    "-",
    { label: ts("settingsMenu"), accelerator: "CmdOrCtrl+,", run: () => void openSettingsWindow() },
    {
      label: ts("checkForUpdates"),
      run: () =>
        void useUpdates
          .getState()
          .check()
          .then(() => openSettingsWindow("general"))
          .catch(fail),
    },
    "-",
    { label: ts("hideApp"), predefined: "Hide" },
    { label: ts("hideOthers"), predefined: "HideOthers" },
    { label: ts("showAll"), predefined: "ShowAll" },
    "-",
    { label: ts("quitApp"), id: QUIT_ID, accelerator: "CmdOrCtrl+Q" },
  ];

  const file: NativeItem[] = [
    { label: ts("newNote"), accelerator: MAC ? "CmdOrCtrl+N" : undefined, run: () => void openAddWindow().catch(fail) },
    { label: ts("newDeck"), enabled: !studying, run: () => useShell.getState().setCreatingDeck(true) },
    { label: ts("newFilteredDeck"), enabled: !studying, run: () => openFilteredDeck() },
    "-",
    { label: trLabel("qt-accel-import"), accelerator: "CmdOrCtrl+Shift+I", enabled: !studying, run: () => void importPackage().catch(fail) },
    { label: trLabel("qt-accel-export"), accelerator: "CmdOrCtrl+E", enabled: !studying, run: () => useExport.getState().show() },
    "-",
    { label: trLabel("qt-accel-switch-profile"), accelerator: "CmdOrCtrl+Shift+P", enabled: !studying, run: () => void useApp.getState().switchProfile().catch(fail) },
    "-",
    ...(MAC ? [{ label: ts("closeWindow"), predefined: "CloseWindow" as const }] : [{ label: trLabel("qt-accel-exit"), id: QUIT_ID, accelerator: "Ctrl+Q" }]),
  ];

  const edit: NativeItem[] = [
    // On with nothing in the collection to undo or redo: in a text field these are the text's own.
    { label: state.undo, accelerator: "CmdOrCtrl+Z", run: () => editCommand("undo") },
    { label: state.redo, accelerator: "CmdOrCtrl+Shift+Z", run: () => editCommand("redo") },
    "-",
    { label: ts("cut"), predefined: "Cut" },
    { label: ts("copy"), predefined: "Copy" },
    { label: ts("paste"), predefined: "Paste" },
    { label: trLabel("qt-accel-select-all"), predefined: "SelectAll" },
    "-",
    { label: trLabel("qt-accel-find"), accelerator: "CmdOrCtrl+F", enabled: !studying, run: () => editCommand("find") },
  ];

  const view: NativeItem[] = [
    {
      label: state.sidebarHidden ? ts("showSidebar") : ts("hideSidebar"),
      accelerator: MAC ? "Ctrl+Cmd+S" : "Ctrl+Alt+S",
      enabled: !studying,
      run: () => usePrefs.getState().toggleSidebar(),
    },
    {
      label: state.inspectorShown ? ts("hideInspector") : ts("showInspector"),
      accelerator: "CmdOrCtrl+Alt+I",
      enabled: route.name === "decks",
      run: () => {
        const shell = useShell.getState();
        shell.toggleInspector(inspectorVisible(shell.inspector, window.innerWidth));
      },
    },
    "-",
    { label: t("nav.decks"), enabled: route.name !== "decks", run: () => go({ name: "decks" }) },
    { label: t("nav.browse"), enabled: !browsing, run: () => go({ name: "browse" }) },
    { label: t("nav.stats"), enabled: route.name !== "stats", run: () => go({ name: "stats" }) },
    "-",
    { label: ts("actualSize"), accelerator: "CmdOrCtrl+0", run: () => zoom("reset") },
    { label: trLabel("qt-accel-zoom-in"), accelerator: "CmdOrCtrl+=", run: () => zoom("in") },
    { label: trLabel("qt-accel-zoom-out"), accelerator: "CmdOrCtrl+-", run: () => zoom("out") },
    "-",
    MAC ? { label: trLabel("qt-accel-full-screen"), predefined: "Fullscreen" } : { label: trLabel("qt-accel-full-screen"), accelerator: "F11", run: () => void toggleFullscreen() },
  ];

  const due = deck ? deck.newCount + deck.learnCount + deck.reviewCount : 0;
  const study: NativeItem[] = studying
    ? [
        // Each Card flips between question and answer; these check the side when chosen rather than
        // rebuilding the menu bar twice a Card.
        { label: tr("studying-show-answer"), enabled: onCard, run: onSide("question", " ") },
        "-",
        { label: tr("studying-again"), enabled: onCard, run: onSide("answer", "1") },
        { label: tr("studying-hard"), enabled: onCard, run: onSide("answer", "2") },
        { label: tr("studying-good"), enabled: onCard, run: onSide("answer", "3") },
        { label: tr("studying-easy"), enabled: onCard, run: onSide("answer", "4") },
        "-",
        { label: tr("actions-replay-audio"), enabled: onCard, run: () => pressChord("r") },
        { label: `${tr("actions-options")}…`, run: () => pressChord("o") },
        "-",
        { label: ts("endSession"), run: () => pressChord("Escape") },
      ]
    : [
        {
          label: deck && due > 0 ? ts("studyDeck", { deck: leafName(deck.name) }) : tr("studying-study-now"),
          enabled: !!deck && due > 0,
          run: () => deck && go({ name: "study", deckId: deck.deckId }),
        },
        { label: trLabel("qt-misc-study-deck"), run: () => openStudyDeck() },
        "-",
        { label: `${tr("actions-custom-study")}…`, enabled: !!deck && !deck.filtered, run: () => deck && openCustomStudy(deck.deckId) },
        { label: ts("newFilteredDeck"), run: () => openFilteredDeck() },
      ];

  const flags: NativeItem[] = FLAG_KEYS.map((key, i) => ({
    label: tr(key),
    enabled: cardEnabled(`Ctrl+${i + 1}`, `Ctrl+${i + 1}`),
    run: card(`Ctrl+${i + 1}`, `Ctrl+${i + 1}`),
  }));
  const cardMenu: NativeItem[] = [
    { label: ts("editCard"), enabled: cardEnabled("e", null), run: card("e", null) },
    { label: tr("actions-card-info"), enabled: cardEnabled("i", "Ctrl+Shift+I"), run: card("i", "Ctrl+Shift+I") },
    { label: tr("studying-flag-card"), enabled: onCard, items: flags },
    { label: tr("studying-mark-note"), enabled: cardEnabled("*", "Ctrl+K"), run: card("*", "Ctrl+K") },
    "-",
    { label: tr("studying-bury-card"), enabled: cardEnabled("-", "Ctrl+Shift+J"), run: card("-", "Ctrl+Shift+J") },
    { label: tr("studying-bury-note"), enabled: cardEnabled("=", null), run: card("=", null) },
    { label: tr("actions-suspend-card"), enabled: cardEnabled("@", "Ctrl+J"), run: card("@", "Ctrl+J") },
    { label: tr("studying-suspend-note"), enabled: cardEnabled("!", null), run: card("!", null) },
    "-",
    { label: `${tr("actions-set-due-date")}…`, enabled: cardEnabled("Ctrl+Shift+D", "Ctrl+Shift+D"), run: card("Ctrl+Shift+D", "Ctrl+Shift+D") },
    { label: `${tr("actions-forget-card")}…`, enabled: cardEnabled("Ctrl+Alt+N", "Ctrl+Alt+N"), run: card("Ctrl+Alt+N", "Ctrl+Alt+N") },
    "-",
    { label: ts("deleteNote"), enabled: cardEnabled("Ctrl+Delete", "Ctrl+Delete"), run: card("Ctrl+Delete", "Ctrl+Delete") },
  ];

  const deckMenu: NativeItem[] = deck && !studying ? deckActions(deck) : [{ label: tr("decks-study"), enabled: false }];

  const tools: NativeItem[] = [
    { label: tr("database-check-title"), run: () => void checkDatabase().catch(fail) },
    { label: tr("media-check-window-title"), run: () => void checkMedia().catch(fail) },
    { label: tr("empty-cards-window-title"), run: () => void emptyCards().catch(fail) },
    "-",
    { label: t("tools.createBackup"), run: () => void createBackup().catch(fail) },
    { label: trLabel("qt-accel-load-backup"), run: () => void openBackup().catch(fail) },
    "-",
    { label: tr("qt-misc-manage-note-types"), accelerator: "CmdOrCtrl+Shift+N", enabled: !studying, run: () => go({ name: "notetypes" }) },
    { label: `${tp("manage")}…`, enabled: !studying, run: () => go({ name: "plugins" }) },
    "-",
    { label: tr("qt-misc-sync"), enabled: !state.syncing, run: () => useShell.getState().sync?.() },
    { label: tr("sync-media-log-title"), run: () => useSync.getState().showLog(true) },
    ...(MAC ? [] : (["-", { label: ts("settingsMenu"), accelerator: "Ctrl+,", run: () => void openSettingsWindow() }] as NativeItem[])),
  ];

  const windowMenu: NativeItem[] = [
    { label: ts("minimize"), predefined: "Minimize" },
    { label: ts("zoomWindow"), predefined: "Maximize" },
    "-",
    { label: ts("bringAllToFront"), predefined: "BringAllToFront" },
  ];

  const help: NativeItem[] = [
    { label: ts("keyboardShortcuts"), run: () => useShortcutsSheet.getState().show() },
    { label: trLabel("qt-accel-guide"), run: () => void openManual().catch(fail) },
    ...(MAC
      ? []
      : ([
          "-",
          { label: ts("checkForUpdates"), run: () => void openSettingsWindow("general") },
          { label: ts("about"), run: () => void openSettingsWindow("general") },
        ] as NativeItem[])),
  ];

  return {
    appMenu,
    menus: [
      { label: trLabel("qt-accel-file"), items: file },
      { label: trLabel("qt-accel-edit"), items: edit },
      { label: trLabel("qt-accel-view"), items: view },
      { label: ts("studyMenu"), items: study },
      { label: ts("cardMenu"), items: cardMenu },
      { label: ts("deckMenu"), items: deckMenu },
      { label: trLabel("qt-accel-tools"), items: tools },
      ...(MAC ? [{ label: ts("windowMenu"), items: windowMenu }] : []),
      { label: trLabel("qt-accel-help"), items: help },
    ],
  };
}

/** The state the menus show, kept current. */
function useMenuState(): MenuState {
  const route = useNav((s) => s.route);
  const { data: undoStatus } = useUndoStatus(true);
  const sidebarHidden = usePrefs((s) => s.sidebarCollapsed);
  const inspector = useShell((s) => s.inspector);
  const phase = useSession((s) => s.phase);
  const { data: tree } = useDeckTree();
  const { data: current } = useCurrentDeck();
  const syncing = useSync((s) => s.phase !== "idle");
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return {
    route,
    undo: undoLabel(undoStatus),
    redo: redoLabel(undoStatus),
    sidebarHidden,
    inspectorShown: inspectorVisible(inspector, width),
    cardUp: studyHasCard(route.name, phase),
    deck: current ? findDeck(tree, current.id) : undefined,
    syncing,
  };
}

/** Installs the menus as the application menu (macOS). Rebuilt when what they show changes. */
export function MenuBar() {
  const state = useMenuState();
  const lang = useApp((s) => s.profile?.id);
  // The Deck by what the menus show of it: a refetched tree is a new object with the same values.
  const deck = state.deck;
  const deckKey = deck ? `${deck.deckId}:${deck.name}:${deck.filtered}:${deck.newCount}:${deck.learnCount}:${deck.reviewCount}` : "";
  const menus = useMemo(() => buildMenus(state), [state.route, state.undo, state.redo, state.sidebarHidden, state.inspectorShown, state.cardUp, deckKey, state.syncing, lang]);

  useEffect(() => {
    if (!MAC) return;
    const timer = setTimeout(() => void installMenuBar(ts("hayakiMenu"), menus.appMenu, menus.menus), 40);
    return () => clearTimeout(timer);
  }, [menus]);

  // With no profile open (the profile chooser), none of the profile's commands stay in the menu bar.
  useEffect(
    () => () => {
      if (MAC) void installMenuBar(ts("hayakiMenu"), minimalAppMenu(), [{ label: trLabel("qt-accel-edit"), items: minimalEditMenu() }]);
    },
    [],
  );

  return null;
}

type MenuParts = { menu: Menu; parts: Submenu[] };
let installed: MenuParts | null = null;
let installing = 0;

const free = (parts: (Menu | Submenu)[]) => Promise.all(parts.map((part) => part.close().catch(() => undefined)));

/** Makes these menus the app's menu bar, and frees the ones it replaces (their items and actions). Waits for an open menu to close. */
export async function installMenuBar(appLabel: string, appMenu: NativeItem[], menus: { label: string; items: NativeItem[] }[]): Promise<void> {
  const mine = ++installing;
  await menuTurn(async () => {
    // A newer menu bar is on its way: this one is never shown.
    if (mine !== installing) return;
    try {
      const app = await Submenu.new({ text: appLabel, items: toOptions(appMenu) });
      const subs = await Promise.all(menus.map((m) => Submenu.new({ text: m.label, items: toOptions(m.items) })));
      if (mine !== installing) {
        await free([app, ...subs]);
        return;
      }
      const menu = await Menu.new({ items: [app, ...subs] });
      const replaced = await menu.setAsAppMenu();
      const windowSub = subs[menus.findIndex((m) => m.label === ts("windowMenu"))];
      await windowSub?.setAsWindowsMenuForNSApp().catch(() => undefined);
      const helpSub = menus.length > 2 ? subs[subs.length - 1] : undefined;
      await helpSub?.setAsHelpMenuForNSApp().catch(() => undefined);
      const previous = installed;
      installed = { menu, parts: [app, ...subs] };
      const stale: (Menu | Submenu)[] = [];
      if (replaced && replaced.rid !== previous?.menu.rid) stale.push(replaced);
      if (previous) stale.push(previous.menu, ...previous.parts);
      if (stale.length) await free(stale);
    } catch (error) {
      console.warn("menu bar", error);
    }
  });
}

function minimalAppMenu(): NativeItem[] {
  return [
    { label: ts("hideApp"), predefined: "Hide" },
    { label: ts("hideOthers"), predefined: "HideOthers" },
    { label: ts("showAll"), predefined: "ShowAll" },
    "-",
    { label: ts("quitApp"), id: QUIT_ID, accelerator: "CmdOrCtrl+Q" },
  ];
}

function minimalEditMenu(): NativeItem[] {
  return [
    { label: ts("cut"), predefined: "Cut" },
    { label: ts("copy"), predefined: "Copy" },
    { label: ts("paste"), predefined: "Paste" },
    { label: trLabel("qt-accel-select-all"), predefined: "SelectAll" },
  ];
}

/** Windows and Linux: the same menus behind ⋯ at the toolbar's end. */
export function MoreMenuButton() {
  const state = useMenuState();
  return (
    <ToolbarMenuButton iconOnly label={ts("more")} items={() => buildMenus(state).menus.map((m) => ({ label: m.label, items: m.items }))}>
      <MoreHorizontal />
    </ToolbarMenuButton>
  );
}
