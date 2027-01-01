// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The main window (DESIGN.md › Layout): a source-list sidebar, one
 * unified toolbar whose trailing items belong to the area on screen, and the
 * area itself. Settings and Add are windows of their own (main.tsx routes a
 * document to its window); here they are opened, never navigated to.
 */
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PanelLeft } from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ComponentType, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { dividerLine } from "@/components/side-pane";
import { ToolbarButton } from "@/components/toolbar";
import { AppToaster, cn, LateSpinner, LoadError, TooltipProvider } from "@/components/ui";
import { ConfirmHost } from "@/components/confirm";
import { errorMessage, isTyping, popupOpen } from "@/lib/dom";
import { handledByPage } from "@/lib/handled-keys";
import { t, tr, trLabel } from "@/lib/i18n";
import { importPackage } from "@/lib/import";
import { beforeProfileClose, beforeProfileCloseFirst } from "@/lib/lifecycle";
import { setRouteRedirect, useNav, type Route } from "@/lib/nav";
import { receiveOpenedFiles } from "@/lib/opened-files";
import { pluginPanelTitle } from "@/lib/plugins/host";
import { setDataFolder } from "@/lib/profiles";
import { clampSidebarWidth, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN, usePrefs } from "@/lib/prefs";
import { startDueClock } from "@/lib/due-clock";
import { onQueriesReset, useCurrentDeck } from "@/lib/queries";
import { askAboutOpenWork } from "@/lib/replace-collection";
import { useApp } from "@/lib/session-store";
import { tp } from "@/lib/strings/plugins";
import { ts } from "@/lib/strings/shell";
import { useSync } from "@/lib/sync";
import { useUpdates } from "@/lib/updates";
import { useAppearanceSync, useWindowMaterial } from "@/lib/useAppearance";
import { CardInfoHost } from "@/screens/card-info";
import { DeckDialogsHost } from "@/screens/decks/actions";
import { DecksScreen, NewDeckHost } from "@/screens/Decks";
import { FilteredHost } from "@/screens/filtered";
import { PackageImportHost } from "@/screens/import-csv/host";
import { savePreferenceForSettings } from "@/screens/preferences/save";
import { StudyScreen } from "@/screens/Study";
import { useWebViewAccelerators } from "@/shell/accelerators-hook";
import { AnkiConnectHost } from "@/shell/AnkiConnectHost";
import { openBackup, restoreBackup } from "@/shell/Backups";
import { CommandPalette } from "@/shell/CommandPalette";
import { ExportDialog, useExport } from "@/shell/ExportDialog";
import { ReplacingDialog } from "@/shell/ReplacingDialog";
import { LifecycleHost } from "@/shell/Lifecycle";
import { MenuBar, MoreMenuButton } from "@/shell/menubar";
import { PluginHost } from "@/shell/PluginHost";
import { ProfileChooser } from "@/shell/ProfileChooser";
import { inspectorVisible, useShell } from "@/shell/shell-state";
import { ShortcutsSheet } from "@/shell/ShortcutsSheet";
import { Sidebar } from "@/shell/Sidebar";
import { useSyncAction } from "@/shell/Sync";
import { BackButton, SyncButton, ToolbarSearch } from "@/shell/toolbar-parts";
import { bringsToolbarItems, searchesInBrowse } from "@/shell/toolbar-routes";
import { useToolbarSlot } from "@/shell/toolbar-slot";
import { checkDatabase, checkMedia, emptyCards, ToolsHost } from "@/shell/Tools";
import { closeSecondaryWindows, onMainMessage, openAddWindow, openSettingsWindow, shareStateAcrossWindows, type MainMessage } from "@/shell/window-bridge";
import { restoreFrame, trackFrame, trackFullscreen, trackWindowFocus } from "@/shell/window-frame";
import { WindowHost } from "@/shell/WindowHost";
import { chooseLanguageForSettings } from "@/shell/WindowSettings";
import { applyStoredZoom, zoom } from "@/shell/zoom";

/** The larger screens, each in a file of its own: the app starts with only what Decks and Study need. */
const screensToLoad: (() => Promise<unknown>)[] = [];

function loadedLater<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let screen: ComponentType<P> | undefined;
  const get = async () => (screen ??= await load());
  const Later = lazy(async () => ({ default: await get() }));
  screensToLoad.push(get);
  return function LoadedLater(props: P) {
    // Once it is here it is drawn at once: `lazy` would leave one empty frame even then.
    const [Screen] = useState(() => screen ?? Later);
    return <Screen {...props} />;
  };
}

// In this order they are fetched once the app has started.
const BrowseScreen = loadedLater(() => import("@/screens/browse/Browse").then((m) => m.BrowseScreen));
const StatsScreen = loadedLater(() => import("@/screens/stats/Stats").then((m) => m.StatsScreen));
const DeckOptionsScreen = loadedLater(() => import("@/screens/deck-options/DeckOptions").then((m) => m.DeckOptionsScreen));
const NotetypesScreen = loadedLater(() => import("@/screens/notetypes").then((m) => m.NotetypesScreen));
const NotetypeEditorScreen = loadedLater(() => import("@/screens/notetypes").then((m) => m.NotetypeEditorScreen));
const ChangeNotetypeScreen = loadedLater(() => import("@/screens/change-notetype").then((m) => m.ChangeNotetypeScreen));
const ImportCsvScreen = loadedLater(() => import("@/screens/import-csv").then((m) => m.ImportCsvScreen));
const ImageOcclusionScreen = loadedLater(() => import("@/screens/image-occlusion").then((m) => m.ImageOcclusionScreen));
const PluginsScreen = loadedLater(() => import("@/screens/plugins/PluginsScreen").then((m) => m.PluginsScreen));
const PluginPanelScreen = loadedLater(() => import("@/screens/plugins/PanelScreen").then((m) => m.PluginPanelScreen));

/** Fetches the larger screens a moment after the start, one after another, so the first visit to one is as quick as the next. */
function useScreensAhead(): void {
  useEffect(() => {
    let left = false;
    const timer = window.setTimeout(async () => {
      for (const load of screensToLoad) {
        if (left) return;
        // A screen that fails to load says so when it is opened.
        await load().catch(() => undefined);
      }
    }, 400);
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, []);
}

const MAC = typeof navigator !== "undefined" && /Mac OS X|Macintosh/i.test(navigator.userAgent);

function routeTitle(route: Route): string {
  switch (route.name) {
    case "decks":
    case "deck":
    case "settings":
    case "add":
      return t("nav.decks");
    case "deck-options":
      return tr("deck-config-title");
    case "browse":
      return t("nav.browse");
    case "stats":
      return t("nav.stats");
    case "notetypes":
      return tr("notetypes-note-types");
    case "notetype":
      return tr("notetypes-notetype");
    case "change-notetype":
      return tr("browsing-change-notetype");
    case "import-csv":
      return t("decks.import");
    case "image-occlusion":
      return tr("notetypes-image-occlusion-name");
    case "plugins":
      return tp("title");
    case "plugin":
      return pluginPanelTitle(route.pluginId, route.panelId);
    case "study":
      return "";
  }
}

/** Pages that replace an area for one task show Back (⌘[) before their title. */
export function isSubpage(route: Route): boolean {
  return ["deck-options", "notetypes", "notetype", "change-notetype", "import-csv", "image-occlusion", "plugins"].includes(route.name);
}

/* ------------------------------ Toolbar ------------------------------ */

/** In the narrowest toolbar Browse's search field takes the title's place while it is typed in. */
const OVER_TITLE = "@max-[480px]/toolbar:group-has-[[data-over-title]:focus-within]/toolbar:invisible";

function UnifiedToolbar({ sidebarHidden }: { sidebarHidden: boolean }) {
  const route = useNav((s) => s.route);
  const toggleSidebar = usePrefs((s) => s.toggleSidebar);
  const { title, subtitle, edited } = useToolbarSlot((s) => s.page);
  const setElement = useToolbarSlot((s) => s.setElement);

  return (
    <header
      data-tauri-drag-region
      className={cn(
        "@container/toolbar flex h-[52px] shrink-0 items-center gap-1.5 border-b border-line bg-bg pe-3",
        // Beside the sidebar the glyph of its button stands on the content's edge, and the title over the Deck names.
        sidebarHidden ? "ps-[calc(var(--traffic-inset)+10px)]" : "ps-4",
      )}
    >
      {/* The items go by the room that is theirs, without the ⋯ of Windows and Linux, so they fold alike on every system. */}
      <div data-tauri-drag-region className="@container/toolbar group/toolbar flex min-w-0 flex-1 items-center gap-1.5 self-stretch">
        <ToolbarButton
          iconOnly
          label={sidebarHidden ? ts("showSidebar") : ts("hideSidebar")}
          keys={MAC ? "Ctrl+Cmd+S" : "Ctrl+Alt+S"}
          aria-expanded={!sidebarHidden}
          aria-controls="sidebar"
          // Its glyph keeps its place above the content's edge.
          className="@max-[700px]/toolbar:w-8"
          onClick={toggleSidebar}
        >
          <PanelLeft />
        </ToolbarButton>
        {isSubpage(route) && <BackButton />}
        {/* The title takes the room the items leave, 24px before the first of them. The search field gives way to it;
            then the name of a page's subject is cut, down to 96px, while an area's keeps its own width. */}
        <div data-tauri-drag-region className={cn(OVER_TITLE, "flex flex-col justify-center pe-[18px] ps-1.5", title ? "min-w-[120px] shrink-[99] grow" : "min-w-min flex-1")}>
          <h1 data-tauri-drag-region title={title} className={cn("truncate text-title font-semibold leading-[1.2] text-ink", !title && "max-w-[240px]")}>
            {title ?? routeTitle(route)}
          </h1>
          {(edited || subtitle) && (
            <p
              data-tauri-drag-region
              title={edited ? undefined : (subtitle ?? undefined)}
              // As wide as the title, and 116px at least, which holds "カード 1,234,567 枚": a count that changes moves nothing. 20px of it are of the gap.
              className="tabular flex w-0 min-w-[max(100%+20px,96px)] items-center gap-1.5 text-caption font-normal leading-[1.25] text-ink-2"
            >
              {edited && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-accent" />}
              <span data-tauri-drag-region className="truncate">
                {edited ? t("common.edited") : subtitle}
              </span>
            </p>
          )}
        </div>
        {/* An area's own items render here, each an item of this row, so that they give way to the title in order. */}
        <div ref={setElement} className="contents" />
        {!bringsToolbarItems(route) && (
          <>
            <SyncButton />
            <ToolbarSearch />
          </>
        )}
      </div>
      {!MAC && <MoreMenuButton />}
    </header>
  );
}

/* ------------------------------ Areas ------------------------------ */

/** Routes that share a key keep their screen mounted (Browse takes new searches in place). */
function routeKey(route: Route): string {
  switch (route.name) {
    case "deck-options":
      return `${route.name}:${route.deckId}`;
    case "notetype":
      return `notetype:${route.notetypeId}`;
    case "import-csv":
      return `import-csv:${route.path}`;
    case "plugin":
      return `plugin:${route.pluginId}:${route.panelId}`;
    case "deck":
    case "settings":
    case "add":
      return "decks";
    default:
      return route.name;
  }
}

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case "decks":
    case "deck":
    case "settings":
    case "add":
      // Settings and Add open windows (see the redirect); a stray route shows Decks.
      return <DecksScreen initialDeckId={route.name === "deck" ? route.deckId : undefined} />;
    case "study":
      return <StudyScreen deckId={route.deckId} />;
    case "deck-options":
      return <DeckOptionsScreen deckId={route.deckId} />;
    case "browse":
      return <BrowseScreen search={route.search} find={route.find} />;
    case "stats":
      return <StatsScreen deckId={route.deckId} />;
    case "notetypes":
      return <NotetypesScreen />;
    case "notetype":
      return <NotetypeEditorScreen notetypeId={route.notetypeId} tab={route.tab} />;
    case "change-notetype":
      return <ChangeNotetypeScreen noteIds={route.noteIds} />;
    case "import-csv":
      return <ImportCsvScreen path={route.path} />;
    case "image-occlusion":
      return <ImageOcclusionScreen mode={route.mode} />;
    case "plugins":
      return <PluginsScreen />;
    case "plugin":
      return <PluginPanelScreen pluginId={route.pluginId} panelId={route.panelId} />;
  }
}

/** Settings and Add are windows; the old Deck overview is the Decks area with that Deck selected. */
function useWindowRoutes(): void {
  useEffect(() => {
    const fail = (error: unknown) => toast.error(error instanceof Error ? error.message : String(error));
    setRouteRedirect((route) => {
      if (route.name === "settings") {
        void openSettingsWindow().catch(fail);
        return true;
      }
      if (route.name === "add") {
        void openAddWindow().catch(fail);
        return true;
      }
      if (route.name === "deck") {
        useShell.getState().selectDeck(route.deckId);
        useNav.getState().go({ name: "decks" });
        return true;
      }
      return false;
    });
    return () => setRouteRedirect(null);
  }, []);
}

/** Requests from the Settings and Add windows, which the main window carries out. */
function runMainMessage(message: MainMessage): void {
  const fail = (error: unknown) => toast.error(error instanceof Error ? error.message : String(error));
  switch (message.kind) {
    case "navigate":
      useNav.getState().go(message.route);
      break;
    case "sync":
      useShell.getState().sync?.();
      break;
    case "switch-profile":
      void useApp.getState().switchProfile().catch(fail);
      break;
    case "open-profile":
      void useApp.getState().open(message.id).catch(fail);
      break;
    case "import":
      void importPackage().catch(fail);
      break;
    case "check-database":
      void checkDatabase().catch(fail);
      break;
    case "check-media":
      void checkMedia().catch(fail);
      break;
    case "empty-cards":
      void emptyCards().catch(fail);
      break;
    case "backups":
      void openBackup().catch(fail);
      break;
    case "restore-backup":
      void restoreBackup(message.path).catch(fail);
      break;
    case "export":
      useExport.getState().show(message.deckId ? BigInt(message.deckId) : undefined);
      break;
    case "zoom":
      // Zoom belongs to the main window, which stores it.
      zoom(message.action);
      break;
    case "choose-language":
      void chooseLanguageForSettings(message.code);
      break;
    case "profiles-changed":
      void useApp.getState().refreshProfiles().catch(fail);
      break;
    case "set-preference":
      void savePreferenceForSettings(message.change);
      break;
    case "sync-prefs":
      void useSync.getState().setPrefs(message.prefs).catch(fail);
      break;
    case "sign-out":
      if (useSync.getState().phase !== "idle") toast(tr("sync-must-wait-for-end"));
      else void useSync.getState().signOut().catch(fail);
      break;
    case "media-log":
      useSync.getState().showLog(true);
      break;
    case "install-update":
      // Downloaded from Settings; the shell holds it and restarts into it.
      void (async () => {
        if (!(await beforeProfileClose())) return;
        await invoke("update_install");
      })().catch((error) => toast.error(t("settings.updatesFailed"), { description: errorMessage(error) }));
      break;
    case "set-data-folder": {
      // Settings has already asked. The app restarts once the folder is set.
      const id = toast.loading(t("settings.dataFolderMoving"));
      void (async () => {
        if (!(await beforeProfileClose())) {
          toast.dismiss(id);
          return;
        }
        await setDataFolder(message.path);
      })().catch((error) => toast.error(t("settings.dataFolderFailed"), { id, description: errorMessage(error) }));
      break;
    }
    default:
      console.warn("Unhandled window message", message satisfies never);
  }
}

function useGlobalShortcuts() {
  const go = useNav((s) => s.go);
  const { data: current } = useCurrentDeck();
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (handledByPage(e) || isTyping(e.target)) return;
      if (document.querySelector("[role=dialog]")) return;
      const route = useNav.getState().route;
      const mod = e.ctrlKey || e.metaKey;
      // ⌃⌘S (macOS), Ctrl+Alt+S (Windows and Linux) and Ctrl/⌘+\ show or hide the sidebar; ⌥⌘I the Inspector.
      const sidebarKeys =
        (e.code === "Backslash" && mod && !e.shiftKey && !e.altKey) ||
        (MAC && e.ctrlKey && e.metaKey && !e.altKey && e.code === "KeyS") ||
        (!MAC && e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && e.code === "KeyS");
      if (sidebarKeys) {
        e.preventDefault();
        usePrefs.getState().toggleSidebar();
        return;
      }
      if (mod && e.altKey && e.code === "KeyI") {
        e.preventDefault();
        const shell = useShell.getState();
        shell.toggleInspector(inspectorVisible(shell.inspector, window.innerWidth));
        return;
      }
      // ⌘[ goes back from a page that replaced an area.
      if (mod && !e.shiftKey && !e.altKey && e.key === "[" && isSubpage(route)) {
        e.preventDefault();
        useNav.getState().back();
        return;
      }
      if (mod && !e.altKey) {
        const key = e.key.toLowerCase();
        if (route.name === "study") return;
        let handled = true;
        if (!e.shiftKey && (e.key === "," || key === "p")) void openSettingsWindow();
        else if (!e.shiftKey && key === "n" && MAC) void openAddWindow();
        else if (e.shiftKey && key === "i") void importPackage();
        else if (e.shiftKey && key === "p") void useApp.getState().switchProfile();
        else if (e.shiftKey && key === "n") go({ name: "notetypes" });
        else if (!e.shiftKey && key === "e") useExport.getState().show();
        else if (!e.shiftKey && key === "f" && !(e.ctrlKey && e.metaKey) && searchesInBrowse(route)) go({ name: "browse", find: true });
        else handled = false;
        if (handled) e.preventDefault();
        return;
      }
      // Study and Browse own their single-key shortcuts; the Decks area owns S, B
      // and T, which act on its selected Deck.
      if (route.name === "study" || route.name === "browse") return;
      if (mod || e.altKey || popupOpen()) return;
      if (route.name === "decks" && "sbt".includes(e.key)) return;
      // A held key does not open a window again and again.
      if (e.repeat) return;
      switch (e.key) {
        case "d":
          go({ name: "decks" });
          break;
        case "a":
          void openAddWindow();
          break;
        case "b":
          go({ name: "browse" });
          break;
        case "t":
        case "T":
          go({ name: "stats" });
          break;
        case "s":
          if (current) go({ name: "study", deckId: current.id });
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [go, current]);
}

/** The draggable edge between the sidebar and the work area. */
function SidebarResizer({
  width,
  dragging,
  onDraft,
  onCommit,
}: {
  width: number;
  dragging: boolean;
  onDraft: (width: number | null) => void;
  onCommit: (width: number) => void;
}) {
  const start = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    const startX = e.clientX;
    const rtl = document.documentElement.dir === "rtl";
    target.setPointerCapture(e.pointerId);
    let latest = width;
    onDraft(latest);
    const move = (ev: PointerEvent) => {
      latest = clampSidebarWidth(width + (rtl ? startX - ev.clientX : ev.clientX - startX));
      onDraft(latest);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      onDraft(null);
      onCommit(latest);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 32 : 8;
    const rtl = document.documentElement.dir === "rtl";
    if (e.key === "ArrowLeft") onCommit(width + (rtl ? step : -step));
    else if (e.key === "ArrowRight") onCommit(width + (rtl ? -step : step));
    else if (e.key === "Home") onCommit(SIDEBAR_MIN);
    else if (e.key === "End") onCommit(SIDEBAR_MAX);
    else if (e.key === "Enter") onCommit(SIDEBAR_DEFAULT);
    else return;
    e.preventDefault();
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={ts("resizeSidebar")}
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={start}
      onDoubleClick={() => onCommit(SIDEBAR_DEFAULT)}
      onKeyDown={onKeyDown}
      data-dragging={dragging || undefined}
      className="group absolute inset-y-0 z-20 -ms-1 w-2 cursor-col-resize outline-none"
      style={{ insetInlineStart: width }}
    >
      {/* Over the sidebar's own line, and as far past it. */}
      <span className={cn(dividerLine, "inset-y-0 start-[3px] w-0.5")} />
    </div>
  );
}

function Workspace() {
  const route = useNav((s) => s.route);
  const focus = route.name === "study";
  const collapsed = usePrefs((s) => s.sidebarCollapsed);
  const storedWidth = clampSidebarWidth(usePrefs((s) => s.sidebarWidth));
  const setSidebarWidth = usePrefs((s) => s.setSidebarWidth);
  const [draftWidth, setDraftWidth] = useState<number | null>(null);
  const width = draftWidth ?? storedWidth;
  const sync = useSyncAction();
  const profileId = useApp((s) => s.profile?.id);
  useGlobalShortcuts();
  useScreensAhead();

  // The toolbar, the menu bar and the other windows start a sync through the shell.
  const runSync = sync.run;
  useEffect(() => {
    useShell.getState().setSync(() => void runSync());
    return () => useShell.getState().setSync(null);
  }, [runSync]);

  // The collection is open here: count what is due again as time passes.
  useEffect(() => startDueClock(), []);

  // Y syncs, as in Anki.
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (handledByPage(e) || isTyping(e.target)) return;
      if (e.key === "y" && !e.ctrlKey && !e.metaKey && !e.altKey && !popupOpen()) {
        e.preventDefault();
        void runSync();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [runSync]);

  const hidden = focus || collapsed;
  // The sidebar slides for its button and its keys alone: not in and out of Study, and not under the divider.
  const [slide, setSlide] = useState({ collapsed, on: false });
  if (slide.collapsed !== collapsed) setSlide({ collapsed, on: !focus });
  else if (slide.on && (focus || draftWidth !== null)) setSlide({ collapsed, on: false });
  const slides = slide.on && (hidden ? "duration-[var(--dur-quick)] ease-standard" : "duration-[var(--dur)] ease-out");
  // A screen holds Card and Deck ids of its own: with another collection it starts over.
  const [collection, setCollection] = useState(0);
  useEffect(() => onQueriesReset(() => setCollection((n) => n + 1)), []);
  const key = `${collection}:${routeKey(route)}`;

  return (
    <div
      className={cn("relative grid h-full", slides && ["transition-[grid-template-columns]", slides])}
      style={{ gridTemplateColumns: `${hidden ? 0 : width}px minmax(0,1fr)`, gridTemplateRows: "minmax(0,1fr)" }}
      onTransitionEnd={(e) => e.target === e.currentTarget && setSlide({ collapsed, on: false })}
    >
      {/* As wide as ever and held at its inner edge, so that it slides out of the window rather than being covered. */}
      <aside
        id="sidebar"
        aria-hidden={hidden}
        inert={hidden}
        className={cn("flex min-w-0 justify-end overflow-hidden border-e border-line", hidden && "invisible", slides && ["transition-[visibility]", slides])}
      >
        <div className="h-full shrink-0" style={{ width: width - 1 }}>
          <Sidebar />
        </div>
      </aside>
      {!hidden && <SidebarResizer width={width} dragging={draftWidth !== null} onDraft={setDraftWidth} onCommit={setSidebarWidth} />}
      <div className="relative min-h-0 min-w-0 overflow-hidden bg-bg">
        {/* What is in the work area has its final width at once and is held at the window's edge: it is laid out once, and nothing in it moves while the sidebar does. */}
        <div className="absolute inset-y-0 end-0 flex flex-col" style={{ width: `calc(100vw - ${hidden ? 0 : width}px)` }}>
          {!focus && <UnifiedToolbar sidebarHidden={hidden} />}
          <main className="min-h-0 flex-1">
            {/* No fade between areas: a desktop window swaps its content at once. */}
            <Suspense fallback={<Waiting />}>
              <ErrorBoundary resetKey={key}>
                <Screen key={key} route={route} />
              </ErrorBoundary>
            </Suspense>
          </main>
        </div>
      </div>
      {sync.dialogs}
      <CommandPalette onSync={() => void sync.run()} />
      <ExportDialog />
      <ReplacingDialog />
      <ToolsHost />
      <AnkiConnectHost onSync={() => void sync.run()} />
      <PackageImportHost />
      <CardInfoHost />
      <FilteredHost />
      <DeckDialogsHost />
      <NewDeckHost />
      <MenuBar />
      {/* A profile's plugins start afresh when another profile opens. */}
      <PluginHost key={profileId} />
    </div>
  );
}

/** In the middle of the room that waits for something, once it takes long enough to say so. */
function Waiting() {
  return (
    <div data-tauri-drag-region role="status" aria-label={t("common.loading")} className="grid h-full place-items-center">
      <LateSpinner className="size-5" />
    </div>
  );
}

/**
 * The window before there is anything in it: the sidebar's ground, the work
 * area and the toolbar's line, where the workspace will have them.
 * `index.html` holds the same elements, for the first paint of all.
 */
export function BootFrame({ children }: { children?: ReactNode }) {
  const hidden = usePrefs((s) => s.sidebarCollapsed);
  const width = clampSidebarWidth(usePrefs((s) => s.sidebarWidth));
  return (
    <div data-boot-frame="" className="flex h-full" style={{ "--boot-sidebar": `${hidden ? 0 : width}px` } as CSSProperties}>
      <div className="w-[var(--boot-sidebar,248px)] shrink-0 overflow-hidden">
        <div data-tauri-drag-region="true" className="h-full border-e border-line bg-sidebar-surface" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col bg-bg">
        <div data-tauri-drag-region="true" className="h-[52px] shrink-0 border-b border-line" />
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

function Boot() {
  const { status, error, profiles, chooseProfile } = useApp();
  if (status === "choose-profile") return <ProfileChooser />;
  if (status === "error") {
    return (
      <LoadError
        data-tauri-drag-region
        className="bg-bg"
        error={error}
        onRetry={() => void useApp.getState().boot()}
        onClose={profiles.length > 0 ? chooseProfile : undefined}
        closeLabel={trLabel("qt-accel-switch-profile")}
      />
    );
  }
  return (
    <BootFrame>
      <Waiting />
    </BootFrame>
  );
}

/** Once per launch, a while after the window is up, and quietly unless there is a newer version. */
function useLaunchUpdateCheck(): void {
  useEffect(() => {
    if (import.meta.env.DEV || !usePrefs.getState().autoCheckUpdates) return;
    const timer = window.setTimeout(() => {
      useUpdates
        .getState()
        .check()
        .then((update) => {
          if (!update) return;
          toast(t("settings.updatesToast", { version: update.version }), {
            duration: 12_000,
            action: { label: t("settings.updatesView"), onClick: () => void openSettingsWindow("general") },
          });
        })
        .catch((error) => console.warn("update check", error));
    }, 8_000);
    return () => window.clearTimeout(timer);
  }, []);
}

/** Window plumbing for the main window: frame memory, full screen, key state, other windows. */
function useMainWindow(): void {
  useEffect(() => {
    shareStateAcrossWindows();
    trackWindowFocus();
    const stopFrame = trackFrame();
    const stopFullscreen = trackFullscreen();
    const stopMessages = onMainMessage(runMainMessage);
    const stopOpened = receiveOpenedFiles();
    // Asked first: if the person keeps the work here, no other window closes.
    const stopWork = beforeProfileCloseFirst(askAboutOpenWork);
    // Settings and Add belong to the open profile: they close before it does.
    const stopClose = beforeProfileCloseFirst(closeSecondaryWindows);
    return () => {
      stopFrame();
      stopFullscreen();
      stopMessages();
      stopOpened();
      stopClose();
      stopWork();
    };
  }, []);
}

export function App() {
  useAppearanceSync();
  useWindowMaterial();
  useWebViewAccelerators();
  useLaunchUpdateCheck();
  useWindowRoutes();
  useMainWindow();
  const status = useApp((s) => s.status);

  useEffect(() => {
    void useApp.getState().boot();
    // Passive effects run after the first paint, so the window shows in the right colours.
    // Not inside requestAnimationFrame: WKWebView on macOS never fires it for a hidden window.
    // The stored frame and zoom land first so the window never jumps once shown.
    void Promise.allSettled([restoreFrame(), applyStoredZoom()]).finally(() => getCurrentWindow().show());
  }, []);

  return (
    <TooltipProvider>
      <ErrorBoundary resetKey={status}>{status === "ready" ? <Workspace /> : <Boot />}</ErrorBoundary>
      <ConfirmHost />
      <LifecycleHost />
      <ShortcutsSheet />
      <WindowHost />
      <AppToaster />
    </TooltipProvider>
  );
}
