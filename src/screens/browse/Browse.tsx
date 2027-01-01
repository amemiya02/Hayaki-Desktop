// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Anki's card browser (`aqt/browser/browser.py`), as one area of the main
 * window (DESIGN.md › Layout): its search field, Cards|Notes and the
 * selection's actions in the window toolbar, a scope bar, the Card or Note
 * table and the selected Note's editor as the trailing inspector, with
 * Anki's actions and shortcuts. The app sidebar's Searches, Tags and Note
 * Types are its sources; a search they send arrives as the `search` prop.
 */
import type { MessageInitShape } from "@bufbuild/protobuf";
import { useQuery } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  CalendarClock,
  CirclePause,
  Columns3,
  CopyPlus,
  Eraser,
  BookmarkMinus,
  Eye,
  ListRestart,
  FileCog,
  Files,
  GraduationCap,
  Filter as FilterIcon,
  Info,
  Upload,
  Flag,
  FlagOff,
  FolderInput,
  ListOrdered,
  MoreHorizontal,
  PanelBottom,
  PanelRight,
  Replace,
  RotateCcw,
  Star,
  Tag,
  Tags,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { dividerLine, SidePane } from "@/components/side-pane";
import { ToolbarButton, ToolbarDivider, ToolbarGroup } from "@/components/toolbar";
import {
  Button,
  cn,
  LateSpinner,
  LoadError,
  Menu,
  MenuCheckItem,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  Segmented,
  SubMenu,
} from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import { ConfigKey_String } from "@/lib/anki/proto/anki/config_pb";
import { BrowserColumns_Sorting, type SortOrderSchema } from "@/lib/anki/proto/anki/search_pb";
import { withChord } from "@/lib/chord";
import { errorMessage } from "@/lib/dom";
import { t, tr, trLabel } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { usePrefs } from "@/lib/prefs";
import { tb } from "@/lib/strings/browse";

import { openCardInfo } from "@/screens/card-info";
import { openFilteredDeck } from "@/screens/filtered";
import { useExport } from "@/shell/ExportDialog";
import { popupMenu, type NativeItem } from "@/shell/native-menu";
import { ToolbarItems, usePageTitle } from "@/shell/toolbar-slot";

import { fetchCurrentState, isBuried, isSuspended, noteIdsFor, useBrowseActions, useCurrentState, type CurrentState } from "./actions";
import {
  readColumns,
  readFlagLabels,
  readNotesMode,
  readSort,
  writeColumns,
  writeNotesMode,
  writeSort,
  type Mode,
  type Sort,
} from "./config";
import { SaveSearchDialog } from "./dialogs";
import { CaretRequest, MULTI_INSPECTOR_GROUPS } from "./inspector";
import { accelerator, actionForKey, SHORTCUTS, type ActionId } from "./keys";
import { CtxCheck, CtxItem, CtxSeparator, CtxSub } from "./menus";
import { MultiSelectionPanel, NoteInspector } from "./NoteInspector";
import { defaultWidth, editorBelow, stepZoom } from "./layout";
import { saveSearch } from "./saved-searches";
import { ScopeBar } from "./ScopeBar";
import { withClause, withoutClauses, type ClauseKind } from "./scope";
import { BrowseSearch } from "./SearchField";
import { foundNothingOut, idSearch, parsable, plainLabel, type NodeInit } from "./search";
import { emptySelection, intersect, invertSelection, moveCursor, orderedSelection, selectAll, type Selection } from "./selection";
import { EDITOR_MIN, INSPECTOR_DEFAULT, inspectorWidthFor, useBrowseCurrent, useBrowseLayout } from "./store";
import { rowHeightAt, Table, type TableHandle } from "./Table";

type Order = MessageInitShape<typeof SortOrderSchema>;

async function defaultSearch(): Promise<string> {
  try {
    const text = (await core.getConfigString({ key: ConfigKey_String.DEFAULT_SEARCH_TEXT })).val;
    if (text.trim()) return text;
  } catch {
    // Fall through to Anki's default.
  }
  return (await core.buildSearchString({ filter: { case: "deck", value: "current" } })).val;
}

/** Shortcut text shown beside menu items. */
function keyLabel(id: ActionId): string | undefined {
  return SHORTCUTS[id];
}

function withoutAccelerators(items: NativeItem[]): NativeItem[] {
  return items.map((item) => (item === "-" ? item : { ...item, accelerator: undefined, items: item.items && withoutAccelerators(item.items) }));
}

/** Shows this screen's search as the route's, without a history entry, so the app sidebar marks the source it came from. */
function showSearchInRoute(search: string): void {
  const route = useNav.getState().route;
  if (route.name === "browse" && route.search !== search) useNav.getState().replace({ name: "browse", search });
}

function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
}

/** Shortcuts that still work while typing in the search field or the editor. */
const WHILE_TYPING = new Set<ActionId>([
  "focusSearch",
  "focusTable",
  "focusEditor",
  "toggleFilters",
  "toggleInspector",
  "toggleMode",
  "next",
  "prev",
  "preview",
  "cardInfo",
  "zoomIn",
  "zoomOut",
  "zoomReset",
]);

/** Buttons of the selection that the narrowest toolbar leaves to More, where each of them has a row. */
const IN_MORE = "@max-[570px]/toolbar:hidden";

const ZOOM = new Set<ActionId>(["zoomIn", "zoomOut", "zoomReset"]);

/** In the app the table's context menu is the system's; in a plain browser (tests, previews) the page draws it. */
const nativeMenus = isTauri();

/** `find`: the search field has the focus first, for ⌘F on a page without a search. */
export function BrowseScreen({ search, find }: { search?: string; find?: boolean }) {
  const inspectorOpen = useBrowseLayout((s) => s.inspectorOpen);
  const setInspectorOpen = useBrowseLayout((s) => s.setInspectorOpen);
  const inspectorWidth = useBrowseLayout((s) => s.inspectorWidth);
  const setInspectorWidth = useBrowseLayout((s) => s.setInspectorWidth);
  const editorFractionBelow = useBrowseLayout((s) => s.editorFractionBelow);
  const setEditorFractionBelow = useBrowseLayout((s) => s.setEditorFractionBelow);
  const layout = useBrowseLayout((s) => s.layout);
  const setLayout = useBrowseLayout((s) => s.setLayout);
  const [windowSize, setWindowSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const below = editorBelow(layout, windowSize.width, windowSize.height);

  const [mode, setMode] = useState<Mode | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [generation, setGeneration] = useState(0);
  const [sort, setSort] = useState<Sort>({ column: "noteFld", reverse: false });
  const [text, setText] = useState(search ?? "");
  const [active, setActive] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [ids, setIds] = useState<bigint[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [selection, setSelection] = useState<Selection>(emptySelection);
  const [saving, setSaving] = useState(false);

  const table = useRef<TableHandle>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const editorPane = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [bodySize, setBodySize] = useState({ width: 0, height: 0 });
  const bodyWidth = bodySize.width;
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setBodySize({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) });
      setWindowSize({ width: window.innerWidth, height: window.innerHeight });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const searchToken = useRef(0);
  const generationCounter = useRef(0);

  const { data: allColumns, error: columnsError, refetch: rereadColumns } = useQuery({ queryKey: ["browse", "allColumns"], queryFn: async () => (await core.allBrowserColumns()).columns });
  const { data: flagLabels } = useQuery({ queryKey: ["browse", "flagLabels"], queryFn: readFlagLabels });
  const byKey = useMemo(() => new Map((allColumns ?? []).map((c) => [c.key, c])), [allColumns]);

  // Latest values for callbacks that outlive a render.
  const state = useRef({ mode, sort, active, ids, selection, columns, text });
  state.current = { mode, sort, active, ids, selection, columns, text };

  const orderFor = useCallback(
    (m: Mode, s: Sort): Order => {
      const column = byKey.get(s.column);
      const sorting = column ? (m === "notes" ? column.sortingNotes : column.sortingCards) : BrowserColumns_Sorting.ASCENDING;
      if (sorting === BrowserColumns_Sorting.NONE) return { value: { case: "none", value: {} } };
      return { value: { case: "builtin", value: { column: s.column, reverse: s.reverse } } };
    },
    [byKey],
  );

  /** Runs a search; an invalid one leaves the results as they were, as in Anki. */
  const runSearch = useCallback(
    async (query: string, opts?: { mode?: Mode; sort?: Sort; selection?: Selection }) => {
      const m = opts?.mode ?? state.current.mode;
      if (!m) return;
      const s = opts?.sort ?? state.current.sort;
      const token = ++searchToken.current;
      setSearching(true);
      try {
        // Anki shows the search the way the core normalizes it.
        const normalized = query.trim() ? (await core.buildSearchString(parsable(query))).val : "";
        const request = { search: normalized, order: orderFor(m, s) };
        const found = (m === "cards" ? await core.searchCards(request) : await core.searchNotes(request)).ids;
        if (token !== searchToken.current) return;
        setIds(found);
        setActive(normalized);
        setText(normalized);
        setSearchError(null);
        const kept = intersect(opts?.selection ?? state.current.selection, found);
        setSelection(
          kept.selected.size > 0 || found.length === 0 ? kept : { selected: new Set([found[0]]), current: found[0], anchor: found[0] },
        );
      } catch (error) {
        if (token !== searchToken.current) return;
        setSearchError(errorMessage(error));
        setIds((previous) => previous ?? []);
      } finally {
        if (token === searchToken.current) setSearching(false);
      }
    },
    [orderFor],
  );

  /** Makes a mode's columns the core's active ones before any row is fetched. */
  const activate = useCallback(async (m: Mode): Promise<string[]> => {
    const cols = await readColumns(m);
    await core.setActiveBrowserColumns({ vals: cols });
    setColumns(cols);
    setGeneration(++generationCounter.current);
    return cols;
  }, []);

  // Start: mode, columns and sort from the collection, then the first search.
  const started = useRef(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!allColumns || started.current) return;
    started.current = true;
    void (async () => {
      try {
        const m: Mode = (await readNotesMode()) ? "notes" : "cards";
        await activate(m);
        const s = await readSort(m);
        setSort(s);
        setMode(m);
        const query = search ?? (await defaultSearch());
        setText(search ?? "");
        state.current.mode = m;
        state.current.sort = s;
        await runSearch(query, { mode: m, sort: s });
        if (find) searchField.current?.focus();
        else table.current?.focus();
      } catch (error) {
        setSearchError(errorMessage(error));
        setIds([]);
      }
    })();
  }, [allColumns, activate, runSearch, search, find, attempt]);

  // A search sent from the app sidebar, the toolbar or another screen, applied in place.
  const lastProp = useRef(search);
  useEffect(() => {
    if (search === lastProp.current) return;
    lastProp.current = search;
    if (!state.current.mode) return;
    if (search === undefined) {
      // Browse itself, chosen again: Anki's default search.
      void defaultSearch().then((query) => {
        setText(query);
        return runSearch(query);
      });
      return;
    }
    setText(search);
    void runSearch(search);
  }, [search, runSearch]);

  // The route follows the search shown, so the app sidebar marks its source
  // only while Browse shows exactly that search, and a click on it applies again.
  useEffect(() => {
    if (active === null) return;
    lastProp.current = active;
    showSearchInRoute(active);
  }, [active]);

  const submitSearch = (query: string) => {
    setText(query);
    void runSearch(query);
  };

  /** A scope bar choice: replaces its clause in the search in the field, keeping the rest. */
  const applyClause = async (kind: ClauseKind, node: NodeInit | null) => {
    try {
      const typed = state.current.text.trim();
      let base = state.current.active ?? "";
      if (typed !== base) {
        try {
          base = typed ? (await core.buildSearchString(parsable(typed))).val : "";
        } catch {
          // An unfinished search in the field: narrow the one shown instead.
        }
      }
      const clause = node ? (await core.buildSearchString(node)).val : null;
      submitSearch(withClause(base, kind, clause));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  /** Clears several scope clauses at once (such as all active Today searches). */
  const clearClauses = async (kinds: readonly ClauseKind[]) => {
    try {
      const typed = state.current.text.trim();
      let base = state.current.active ?? "";
      if (typed !== base) {
        try {
          base = typed ? (await core.buildSearchString(parsable(typed))).val : "";
        } catch {
          // Keep the active search.
        }
      }
      submitSearch(withoutClauses(base, kinds));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const switchMode = useCallback(
    async (next: Mode) => {
      const { mode: m, selection: sel, ids: list, active: query } = state.current;
      if (!m || next === m) return;
      try {
        const chosen = orderedSelection(sel, list ?? []);
        // No rows are fetched while the core switches modes.
        setIds(null);
        await writeNotesMode(next === "notes");
        await activate(next);
        const s = await readSort(next);
        let converted: bigint[] = [];
        if (chosen.length > 0) {
          converted =
            next === "notes"
              ? (await core.searchNotes({ search: idSearch("cid", chosen) })).ids
              : (await core.searchCards({ search: idSearch("nid", chosen) })).ids;
        }
        setMode(next);
        setSort(s);
        state.current.mode = next;
        state.current.sort = s;
        const first = converted[0] ?? null;
        await runSearch(query ?? "", { mode: next, sort: s, selection: { selected: new Set(converted), current: first, anchor: first } });
      } catch (error) {
        toast.error(errorMessage(error));
        setIds((previous) => previous ?? []);
      }
    },
    [activate, runSearch],
  );

  const onSort = useCallback(
    (key: string) => {
      const { mode: m, sort: s, active: query } = state.current;
      if (!m) return;
      const column = byKey.get(key);
      const sorting = column ? (m === "notes" ? column.sortingNotes : column.sortingCards) : BrowserColumns_Sorting.NONE;
      if (sorting === BrowserColumns_Sorting.NONE) {
        toast(tr("browsing-sorting-on-this-column-is-not"));
        return;
      }
      const next: Sort = s.column !== key ? { column: key, reverse: sorting === BrowserColumns_Sorting.DESCENDING } : { column: key, reverse: !s.reverse };
      setSort(next);
      void writeSort(m, next).catch(() => undefined);
      void runSearch(query ?? "", { sort: next });
    },
    [byKey, runSearch],
  );

  const onToggleColumn = useCallback(async (key: string) => {
    const { mode: m, columns: cols } = state.current;
    if (!m) return;
    let next: string[];
    if (cols.includes(key)) {
      if (cols.length === 1) {
        toast(tr("browsing-you-must-have-at-least-one"));
        return;
      }
      next = cols.filter((c) => c !== key);
    } else {
      next = [...cols, key];
    }
    try {
      await writeColumns(m, next);
      setColumns(next);
      setGeneration(++generationCounter.current);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, []);

  /* ------------------------------ Actions ------------------------------ */

  const { data: current } = useCurrentState(mode ?? "cards", mode ? selection.current : null);

  const actionContext = {
    mode: mode ?? "cards",
    current: selection.current,
    selected: () => orderedSelection(state.current.selection, state.current.ids ?? []),
    refresh: () => runSearch(state.current.active ?? ""),
    search: (text: string) => submitSearch(text),
    afterRemove: async () => {
      const { ids: list, selection: sel } = state.current;
      const chosen = orderedSelection(sel, list ?? []);
      const firstIndex = list && chosen.length ? list.indexOf(chosen[0]) : 0;
      const remaining = (list ?? []).filter((id) => !sel.selected.has(id));
      const nextId = remaining[Math.min(firstIndex, remaining.length - 1)];
      await runSearch(state.current.active ?? "", {
        selection: nextId !== undefined ? { selected: new Set([nextId]), current: nextId, anchor: nextId } : emptySelection,
      });
    },
  };
  const actions = useBrowseActions(actionContext, current);
  const runCore = actions.run;
  const currentRef = useRef(current);
  currentRef.current = current;

  // The palette's Card Info reads the current row from here.
  const currentCardId = mode === "cards" ? selection.current : (current?.card?.id ?? null);
  useEffect(() => {
    useBrowseCurrent.setState({ cardId: currentCardId });
    return () => useBrowseCurrent.setState({ cardId: null });
  }, [currentCardId]);

  /** Anki changes the Note Type only when every selected Note shares one. */
  const changeNotetype = async () => {
    const { mode: m, selection: sel, ids: list } = state.current;
    if (!m) return;
    const noteIds = await noteIdsFor(m, orderedSelection(sel, list ?? []));
    if (noteIds.length === 0) return;
    try {
      await core.getSingleNotetypeOfNotes({ noteIds });
    } catch {
      toast(tr("errors-multiple-notetypes-selected"));
      return;
    }
    useNav.getState().go({ name: "change-notetype", noteIds });
  };

  const exportNotes = async () => {
    const { mode: m, selection: sel, ids: list } = state.current;
    if (!m) return;
    const noteIds = await noteIdsFor(m, orderedSelection(sel, list ?? []));
    if (noteIds.length > 0) useExport.getState().show({ noteIds });
  };

  const focusField = () =>
    editorPane.current?.querySelector<HTMLElement>('[contenteditable="true"], textarea, input:not([type="checkbox"])')?.focus();
  const [caret] = useState(() => new CaretRequest(focusField));
  const focusEditor = () => {
    setInspectorOpen(true);
    caret.ask(state.current.selection);
  };

  const runAction = useCallback(
    (id: ActionId) => {
      const { ids: list, selection: sel } = state.current;
      switch (id) {
        case "focusSearch":
          searchField.current?.focus();
          searchField.current?.select();
          return;
        case "focusTable":
          table.current?.focus();
          return;
        case "focusEditor":
          focusEditor();
          return;
        case "toggleFilters":
          // Anki's Toggle Sidebar: the app sidebar holds Browse's sources now.
          usePrefs.getState().toggleSidebar();
          return;
        case "toggleInspector":
          caret.drop();
          setInspectorOpen(!useBrowseLayout.getState().inspectorOpen);
          return;
        case "toggleMode":
          void switchMode(state.current.mode === "cards" ? "notes" : "cards");
          return;
        case "selectAll":
          setSelection(selectAll(sel, list ?? []));
          return;
        case "invert":
          setSelection(invertSelection(sel, list ?? []));
          return;
        case "cardInfo": {
          const cardId = state.current.mode === "cards" ? sel.current : (currentRef.current?.card?.id ?? null);
          if (cardId !== null) openCardInfo(cardId);
          return;
        }
        case "changeNotetype":
          void changeNotetype();
          return;
        case "createFiltered":
          openFilteredDeck({ search: state.current.active ?? "" });
          return;
        case "exportNotes":
          void exportNotes();
          return;
        case "firstCard":
        case "lastCard": {
          const next = moveCursor(sel, list ?? [], id === "firstCard" ? -(list?.length ?? 0) : (list?.length ?? 0), false);
          setSelection(next);
          if (next.current !== null) table.current?.scrollToId(next.current);
          return;
        }
        case "zoomIn":
        case "zoomOut":
        case "zoomReset": {
          const { zoom, setZoom } = useBrowseLayout.getState();
          setZoom(stepZoom(zoom, id === "zoomIn" ? 1 : id === "zoomOut" ? -1 : 0));
          return;
        }
        case "next":
        case "prev": {
          const next = moveCursor(sel, list ?? [], id === "next" ? 1 : -1, false);
          setSelection(next);
          if (next.current !== null) table.current?.scrollToId(next.current);
          return;
        }
        default:
          runCore(id);
      }
    },
    [runCore, setInspectorOpen, switchMode],
  );

  // Anki's browser shortcuts, while this screen is shown. The menu bar runs
  // the same commands by dispatching these keys, so nothing here asks for a
  // trusted event or a focused element.
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (document.querySelector("[role=dialog]")) return;
      const id = actionForKey(e);
      if (!id) return;
      const typing = isEditable(e.target);
      if (typing && !WHILE_TYPING.has(id)) return;
      const target = e.target instanceof Element ? e.target : null;
      // Ctrl+= and Ctrl+- are the editor's subscript and superscript.
      if (target instanceof HTMLElement && target.isContentEditable && ZOOM.has(id)) return;
      // Home and End move within an open menu or list, not the table.
      if ((id === "firstCard" || id === "lastCard") && target?.closest("[role=menu],[role=listbox],[role=dialog]")) return;
      // Ctrl+Delete deletes from the table, or from the menu bar (no element); not from a control elsewhere.
      if (id === "delete" && target && target !== document.body && !target.closest("[role=grid]")) return;
      e.preventDefault();
      e.stopPropagation();
      runAction(id);
    };
    // Capture, so Ctrl+F reaches this screen's search before the app toolbar's.
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, [runAction]);

  /* ------------------------------ Menus ------------------------------ */

  const card = current?.card ?? null;
  const flag = card ? card.flags & 7 : 0;
  const hasSelection = selection.selected.size > 0;

  const actionLabel = (id: ActionId): string => {
    switch (id) {
      case "preview":
        return tr("actions-preview");
      case "changeDeck":
        return tr("browsing-change-deck");
      case "setDue":
        return tr("actions-set-due-date");
      case "forget":
        return trLabel("qt-accel-forget");
      case "reposition":
        return tr("actions-reposition");
      case "toggleSuspend":
        return tr("browsing-toggle-suspend");
      case "toggleBury":
        return tr("browsing-toggle-bury");
      case "addTags":
        return plainLabel(tr("browsing-add-tags2"));
      case "removeTags":
        return plainLabel(tr("browsing-remove-tags"));
      case "toggleMark":
        return tr("browsing-toggle-mark");
      case "findReplace":
        return tr("browsing-find-and-replace");
      case "delete":
        return tr("browsing-delete-notes");
      case "cardInfo":
        return tr("actions-card-info");
      case "changeNotetype":
        return plainLabel(tr("browsing-change-note-type2"));
      case "createFiltered":
        return plainLabel(tr("qt-misc-create-filtered-deck"));
      case "exportNotes":
        return trLabel("qt-accel-export-notes");
      case "gradeNow":
        return tr("actions-grade-now");
      case "createCopy":
        return tr("actions-create-copy");
      case "findDuplicates":
        return tr("browsing-find-duplicates");
      case "clearUnusedTags":
        return tr("browsing-clear-unused-tags");
      case "firstCard":
        return tr("browsing-first-card");
      case "lastCard":
        return tr("browsing-last-card");
      case "zoomIn":
        return trLabel("qt-accel-zoom-in");
      case "zoomOut":
        return trLabel("qt-accel-zoom-out");
      case "zoomReset":
        return trLabel("qt-accel-reset-zoom");
      default:
        return id;
    }
  };

  const icons: Partial<Record<ActionId, ReactNode>> = {
    preview: <Eye />,
    cardInfo: <Info />,
    changeNotetype: <FileCog />,
    createFiltered: <FilterIcon />,
    exportNotes: <Upload />,
    gradeNow: <GraduationCap />,
    createCopy: <CopyPlus />,
    findDuplicates: <Files />,
    clearUnusedTags: <Eraser />,
    firstCard: <ArrowUpToLine />,
    lastCard: <ArrowDownToLine />,
    zoomIn: <ZoomIn />,
    zoomOut: <ZoomOut />,
    zoomReset: <RotateCcw />,
    changeDeck: <FolderInput />,
    setDue: <CalendarClock />,
    forget: <ListRestart />,
    reposition: <ListOrdered />,
    toggleSuspend: <CirclePause />,
    toggleBury: <BookmarkMinus />,
    addTags: <Tag />,
    removeTags: <Tags />,
    toggleMark: <Star />,
    findReplace: <Replace />,
    delete: <Trash2 />,
  };

  const checks: Partial<Record<ActionId, boolean>> = {
    toggleSuspend: isSuspended(card),
    toggleBury: isBuried(card),
    toggleMark: !!current?.marked,
  };

  const groups: ActionId[][] = [
    ["preview", "cardInfo"],
    ["changeDeck", "changeNotetype", "createCopy", "setDue", "forget", "gradeNow", "reposition"],
    ["toggleSuspend", "toggleBury"],
    ["addTags", "removeTags", "toggleMark", "findReplace"],
    ["exportNotes", "delete"],
  ];

  const flagIcon = (n: number) => <Flag style={{ color: `var(--flag-${n})`, fill: `var(--flag-${n})` }} />;
  const flagIds = [1, 2, 3, 4, 5, 6, 7] as const;
  const flagName = (n: number) => flagLabels?.[n - 1] ?? tr("actions-flag-number", { number: n });

  /** The page-drawn row menu: shown where the system menu is unavailable. */
  const rowMenu = (
    <>
      {groups.map((group, gi) => (
        <div key={gi}>
          {gi > 0 && <CtxSeparator />}
          {group.map((id) =>
            id in checks ? (
              <CtxCheck key={id} checked={!!checks[id]} onSelect={() => runAction(id)} shortcut={keyLabel(id)} icon={icons[id]}>
                {actionLabel(id)}
              </CtxCheck>
            ) : (
              <CtxItem key={id} onSelect={() => runAction(id)} shortcut={keyLabel(id)} danger={id === "delete"}>
                {icons[id]}
                {actionLabel(id)}
              </CtxItem>
            ),
          )}
          {gi === 2 && (
            <CtxSub label={tr("browsing-flag")} icon={<Flag />}>
              {flagIds.map((n) => (
                <CtxCheck key={n} checked={flag === n} onSelect={() => runAction(`flag${n}`)} shortcut={keyLabel(`flag${n}`)}>
                  {flagName(n)}
                </CtxCheck>
              ))}
            </CtxSub>
          )}
        </div>
      ))}
    </>
  );

  /** The same menu as a native one, for the row just right-clicked (DESIGN.md › Navigation). */
  const nativeRowItems = (row: CurrentState | undefined): NativeItem[] => {
    const rowCard = row?.card ?? null;
    const rowFlag = rowCard ? rowCard.flags & 7 : 0;
    const rowChecks: Partial<Record<ActionId, boolean>> = {
      toggleSuspend: isSuspended(rowCard),
      toggleBury: isBuried(rowCard),
      toggleMark: !!row?.marked,
    };
    const item = (id: ActionId): NativeItem => ({ label: actionLabel(id), accelerator: accelerator(id), checked: rowChecks[id], run: () => runAction(id) });
    const out: NativeItem[] = [];
    groups.forEach((group, gi) => {
      if (gi > 0) out.push("-");
      out.push(...group.map(item));
      if (gi === 2) {
        out.push({
          label: tr("browsing-flag"),
          items: flagIds.map((n) => ({ label: flagName(n), checked: rowFlag === n, accelerator: accelerator(`flag${n}`), run: () => runAction(`flag${n}`) })),
        });
      }
    });
    return out;
  };

  /** Right-click on a row: the system's menu, built once the row's state is read. Resolves false to fall back to the page's. */
  const showRowMenu = async (id: bigint): Promise<boolean> => {
    const m = state.current.mode;
    if (!m) return false;
    const row = await fetchCurrentState(m, id).catch(() => undefined);
    const items = nativeRowItems(row);
    // An accelerator the system cannot read fails the whole menu; try once without.
    return (await popupMenu(items)) || (await popupMenu(withoutAccelerators(items)));
  };

  /** The flags, in their own menu and in More. */
  const flagRows = (
    <>
      {flagIds.map((n) => (
        <MenuCheckItem key={n} checked={flag === n} onSelect={() => runAction(`flag${n}`)} shortcut={keyLabel(`flag${n}`)} icon={flagIcon(n)}>
          {flagName(n)}
        </MenuCheckItem>
      ))}
      <MenuSeparator />
      <MenuItem disabled={flag === 0} onSelect={() => runAction(`flag${flag}` as ActionId)}>
        <FlagOff />
        {tb("flagNone")}
      </MenuItem>
    </>
  );

  const moreMenu = (
    <MenuContent sideOffset={8}>
      {groups.map((group, gi) => (
        <div key={gi}>
          {gi > 0 && <MenuSeparator />}
          {group.map((id) =>
            id in checks ? (
              <MenuCheckItem key={id} checked={!!checks[id]} onSelect={() => runAction(id)} shortcut={keyLabel(id)} icon={icons[id]}>
                {actionLabel(id)}
              </MenuCheckItem>
            ) : (
              <MenuItem key={id} onSelect={() => runAction(id)} shortcut={keyLabel(id)} danger={id === "delete"} disabled={!hasSelection}>
                {icons[id]}
                {actionLabel(id)}
              </MenuItem>
            ),
          )}
          {gi === 2 && (
            <SubMenu label={tr("browsing-flag")} icon={<Flag />} disabled={!hasSelection}>
              {flagRows}
            </SubMenu>
          )}
        </div>
      ))}
      <MenuSeparator />
      <MenuItem onSelect={() => runAction("createFiltered")} shortcut={keyLabel("createFiltered")}>
        <FilterIcon />
        {actionLabel("createFiltered")}
      </MenuItem>
      <MenuItem onSelect={() => runAction("findDuplicates")}>
        {icons.findDuplicates}
        {actionLabel("findDuplicates")}
      </MenuItem>
      <MenuItem onSelect={() => runAction("clearUnusedTags")}>
        {icons.clearUnusedTags}
        {actionLabel("clearUnusedTags")}
      </MenuItem>
      <MenuSeparator />
      <MenuItem onSelect={() => runAction("firstCard")} shortcut={keyLabel("firstCard")} disabled={!ids?.length}>
        {icons.firstCard}
        {actionLabel("firstCard")}
      </MenuItem>
      <MenuItem onSelect={() => runAction("lastCard")} shortcut={keyLabel("lastCard")} disabled={!ids?.length}>
        {icons.lastCard}
        {actionLabel("lastCard")}
      </MenuItem>
    </MenuContent>
  );

  /** How the table looks, at the end of the scope bar. */
  const viewMenu = (
    <>
      <SubMenu label={tb("columns")} icon={<Columns3 />}>
        {[...(allColumns ?? [])]
          .map((c) => ({ key: c.key, label: mode === "notes" ? c.notesModeLabel : c.cardsModeLabel }))
          .sort((a, b) => a.label.localeCompare(b.label))
          .map((c) => (
            <MenuCheckItem key={c.key} keepOpen checked={columns.includes(c.key)} onSelect={() => void onToggleColumn(c.key)}>
              {c.label}
            </MenuCheckItem>
          ))}
      </SubMenu>
      <SubMenu label={trLabel("qt-accel-layout")} icon={<PanelBottom />}>
        {(["auto", "vertical", "horizontal"] as const).map((value) => (
          <MenuCheckItem key={value} checked={layout === value} onSelect={() => setLayout(value)}>
            {trLabel(`qt-accel-layout-${value}`)}
          </MenuCheckItem>
        ))}
      </SubMenu>
      <MenuSeparator />
      {(["zoomIn", "zoomOut", "zoomReset"] as const).map((id) => (
        <MenuItem key={id} onSelect={() => runAction(id)} shortcut={keyLabel(id)}>
          {icons[id]}
          {actionLabel(id)}
        </MenuItem>
      ))}
    </>
  );

  /* ------------------------------ Layout ------------------------------ */

  const [draggingDivider, setDraggingDivider] = useState(false);

  const startEditorResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const target = e.currentTarget;
    const box = body.current?.getBoundingClientRect();
    if (!box) return;
    target.setPointerCapture(e.pointerId);
    setDraggingDivider(true);
    const move = (ev: PointerEvent) =>
      below ? setEditorFractionBelow((box.bottom - ev.clientY) / box.height) : setInspectorWidth(box.right - ev.clientX);
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      setDraggingDivider(false);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  const resetEditorSize = () => (below ? setEditorFractionBelow(0.5) : setInspectorWidth(INSPECTOR_DEFAULT));
  const onDividerKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      resetEditorSize();
    } else if (!below && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      setInspectorWidth(inspectorWidth + (e.key === "ArrowLeft" ? 16 : -16));
    } else if (below && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      setEditorFractionBelow(editorFractionBelow + (e.key === "ArrowUp" ? 0.04 : -0.04));
    }
  };

  const zoom = useBrowseLayout((s) => s.zoom);
  const storedWidths = useBrowseLayout((s) => (mode ? s.widths[mode] : undefined));
  const tableNeed = columns.reduce((sum, key) => sum + (storedWidths?.[key] ?? defaultWidth(key, zoom)), 0);
  const editorSize = below
    ? Math.max(160, bodySize.height > 0 ? Math.round(bodySize.height * editorFractionBelow) : 260)
    : Math.max(EDITOR_MIN, bodyWidth > 0 ? inspectorWidthFor(bodyWidth, inspectorWidth, tableNeed) : inspectorWidth);

  const multiFlagItems = flagIds.map((n) => ({
    id: `flag${n}` as ActionId,
    n,
    label: flagName(n),
    shortcut: keyLabel(`flag${n}`),
    checked: flag === n,
  }));
  const multiActionGroups = MULTI_INSPECTOR_GROUPS.map((group) =>
    group.map((id) => ({
      id,
      label: actionLabel(id),
      icon: icons[id],
      shortcut: keyLabel(id),
      checked: id in checks ? !!checks[id] : undefined,
      danger: id === "delete",
      disabled: !hasSelection,
    })),
  );
  const multiTitle = tb(mode === "notes" ? "notesSelected" : "cardsSelected", { count: selection.selected.size });

  const single = selection.selected.size === 1 ? [...selection.selected][0] : null;
  const { data: singleCard, isError: unreadable } = useCurrentState("cards", mode === "cards" ? single : null);
  // Undefined while it is not known: the rows are being replaced, or the Card is being read.
  const editorNoteId = ids === null ? undefined : mode === "notes" || single === null ? single : singleCard ? singleCard.noteId : unreadable ? null : undefined;
  const total = ids?.length ?? 0;
  const collectionEmpty = (active ?? "").trim() === "" || active === "deck:*";

  // "1 204 Cards · 3 selected" in the toolbar, under the area's title.
  const shown =
    mode === "notes"
      ? total === 1
        ? tb("notesShownOne")
        : tb("notesShown", { count: total })
      : total === 1
        ? tb("cardsShownOne")
        : tb("cardsShown", { count: total });
  // While Cards|Notes switches, the rows are briefly unknown: the count stays until they arrive.
  const subtitle = useRef<string | null>(null);
  if (ids && mode) subtitle.current = selection.selected.size > 1 ? `${shown} · ${tb("selected", { count: selection.selected.size })}` : shown;
  const unknown = foundNothingOut(searchError, ids);
  usePageTitle({ subtitle: unknown ? null : subtitle.current });

  const empty = (
    <div className="max-w-[420px] text-center">
      <p className="text-body font-medium text-ink">
        {tr(collectionEmpty ? "browsing-empty-collection-title" : "browsing-empty-no-match-title", { "notes-mode": mode === "notes" ? "yes" : "no" })}
      </p>
      {!collectionEmpty && (
        <>
          <p className="selectable mt-2 wrap-anywhere font-mono text-caption text-ink-3">{active}</p>
          <Button size="sm" className="mt-4" onClick={() => submitSearch("")}>
            {tr("browsing-empty-clear-search")}
          </Button>
        </>
      )}
    </div>
  );

  // A narrow toolbar keeps its buttons and the count under the title whole: Suspend and Delete are then in More only,
  // and the dividers go. In the narrowest the other buttons of the selection follow (IN_MORE), so that More and the
  // Inspector's stay in the window. The search field gets what the rest leaves.
  const narrow = bodyWidth > 0 && bodyWidth < 780;
  const divider = !narrow && <ToolbarDivider />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ToolbarItems>
        <BrowseSearch
          ref={searchField}
          value={text}
          onChange={setText}
          onSubmit={submitSearch}
          onClear={() => submitSearch("")}
          onEscape={() => table.current?.focus()}
          onDismissError={() => setSearchError(null)}
          searching={searching}
          error={mode ? searchError : null}
        />
        <Segmented
          label={tr("browsing-toggle-showing-cards-notes")}
          size="sm"
          className="shrink-0"
          value={mode ?? "cards"}
          onChange={(m) => void switchMode(m)}
          options={[
            { value: "cards", label: tr("browsing-cards"), title: withChord(tr("browsing-toggle-showing-cards-notes"), keyLabel("toggleMode")) },
            { value: "notes", label: tr("browsing-notes"), title: withChord(tr("browsing-toggle-showing-cards-notes"), keyLabel("toggleMode")) },
          ]}
        />
        {divider}
        <ToolbarGroup>
          <ToolbarButton iconOnly label={actionLabel("changeDeck")} keys={keyLabel("changeDeck")} disabled={!hasSelection} className={IN_MORE} onClick={() => runAction("changeDeck")}>
            <FolderInput />
          </ToolbarButton>
          <ToolbarButton iconOnly label={actionLabel("addTags")} keys={keyLabel("addTags")} disabled={!hasSelection} className={IN_MORE} onClick={() => runAction("addTags")}>
            <Tag />
          </ToolbarButton>
          <Menu>
            <MenuTrigger asChild disabled={!hasSelection}>
              <ToolbarButton iconOnly label={tr("browsing-flag")} disabled={!hasSelection} className={IN_MORE}>
                {flag ? flagIcon(flag) : <Flag />}
              </ToolbarButton>
            </MenuTrigger>
            <MenuContent sideOffset={8}>
              <MenuLabel>{tr("browsing-flag")}</MenuLabel>
              {flagRows}
            </MenuContent>
          </Menu>
          {!narrow && (
            <>
              <ToolbarButton
                iconOnly
                label={actionLabel("toggleSuspend")}
                keys={keyLabel("toggleSuspend")}
                aria-pressed={isSuspended(card)}
                disabled={!hasSelection}
                onClick={() => runAction("toggleSuspend")}
              >
                <CirclePause />
              </ToolbarButton>
              <ToolbarButton iconOnly label={actionLabel("delete")} keys={keyLabel("delete")} disabled={!hasSelection} onClick={() => runAction("delete")}>
                <Trash2 />
              </ToolbarButton>
            </>
          )}
          <Menu>
            <MenuTrigger asChild>
              <ToolbarButton iconOnly label={t("study.more")}>
                <MoreHorizontal />
              </ToolbarButton>
            </MenuTrigger>
            {moreMenu}
          </Menu>
        </ToolbarGroup>
        {divider}
        <ToolbarButton
          iconOnly
          label={inspectorOpen ? tb("hideInspector") : tb("showInspector")}
          keys={keyLabel("toggleInspector")}
          aria-expanded={inspectorOpen}
          aria-controls="browse-inspector"
          onClick={() => runAction("toggleInspector")}
        >
          <PanelRight />
        </ToolbarButton>
      </ToolbarItems>

      <ScopeBar
        search={active ?? ""}
        onClause={(kind, node) => void applyClause(kind, node)}
        onClearClauses={(kinds) => void clearClauses(kinds)}
        onFocusTable={() => table.current?.focus()}
        onSave={() => setSaving(true)}
        flagLabels={flagLabels}
        view={viewMenu}
      />

      <div ref={body} className={cn("relative isolate flex min-h-0 flex-1 overflow-hidden", below && "flex-col")}>
        <section className="min-h-0 min-w-0 flex-1" aria-label={mode === "notes" ? tr("browsing-notes") : tr("browsing-cards")}>
          {mode && allColumns ? (
            <Table
              ref={table}
              mode={mode}
              columns={columns}
              allColumns={allColumns}
              ids={ids}
              generation={generation}
              ready={generation > 0}
              selection={selection}
              onSelection={setSelection}
              sort={sort}
              onSort={onSort}
              onToggleColumn={(key) => void onToggleColumn(key)}
              rowMenu={rowMenu}
              flagLabels={flagLabels}
              dimmed={!!searchError}
              onRowMenu={nativeMenus ? showRowMenu : undefined}
              onEnter={focusEditor}
              empty={unknown ? null : empty}
            />
          ) : columnsError || searchError ? (
            <LoadError
              error={columnsError ?? searchError}
              onRetry={() => {
                setSearchError(null);
                setIds(null);
                started.current = false;
                void rereadColumns();
                setAttempt((n) => n + 1);
              }}
            />
          ) : (
            <div className="grid h-full place-items-center">
              <LateSpinner className="size-5" />
            </div>
          )}
        </section>

        {inspectorOpen && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation={below ? "horizontal" : "vertical"}
            aria-label={tb("resizePane")}
            onPointerDown={startEditorResize}
            onDoubleClick={resetEditorSize}
            onKeyDown={onDividerKeyDown}
            data-dragging={draggingDivider || undefined}
            style={below ? { bottom: editorSize - 4 } : { insetInlineEnd: editorSize - 4 }}
            className={cn(
              "group absolute z-30 outline-none",
              below ? "inset-x-0 h-2 cursor-row-resize" : "inset-y-0 w-2 cursor-col-resize",
            )}
          >
            <span className={cn(dividerLine, below ? "inset-x-0 top-[3px] h-0.5" : "inset-y-0 start-[3px] w-0.5")} />
          </div>
        )}

        <SidePane
          id="browse-inspector"
          open={inspectorOpen}
          size={editorSize}
          edge={below ? "bottom" : "end"}
          label={trLabel("qt-accel-note")}
          className={below ? "border-t border-line" : "border-s border-line"}
        >
          <div ref={editorPane} className="h-full" style={{ "--inspector-head-h": `${rowHeightAt(zoom)}px` } as CSSProperties}>
            <NoteInspector
              row={single}
              noteId={editorNoteId}
              onReady={(ready) => caret.onReady(ready, state.current.selection)}
              empty={
                selection.selected.size > 1 ? (
                  <MultiSelectionPanel
                    title={multiTitle}
                    flags={multiFlagItems}
                    groups={multiActionGroups}
                    below={below}
                    onAction={runAction}
                  />
                ) : (
                  <EmptyState small title={tb("nothingSelected")} />
                )
              }
            />
          </div>
        </SidePane>
      </div>

      {saving && (
        <SaveSearchDialog
          onClose={() => setSaving(false)}
          onSubmit={async (name) => {
            await saveSearch(name, state.current.active ?? "");
          }}
        />
      )}

      {actions.dialogs}
    </div>
  );
}
