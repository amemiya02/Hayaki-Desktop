// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The Decks area (DESIGN.md › Deck Outline and Inspector): a one-line Today
 * strip, the Deck outline, and the Inspector for the selected Deck. A click
 * selects a Deck and makes it current; Return or a double-click studies it.
 * Anki's overview keys act on the selection: S C O B T R E U.
 */
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronRight, Download, Filter, FolderPlus, PanelRight, Play, Plus, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { HayakiMark } from "@/components/HayakiMark";
import { Keys } from "@/components/keys";
import { PathText } from "@/components/path-text";
import { SidePane } from "@/components/side-pane";
import { ToolbarButton } from "@/components/toolbar";
import { Button, cn, LateSpinner, LoadError, PromptDialog } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { DeckTreeNode } from "@/lib/anki/proto/anki/decks_pb";
import type { CongratsInfoResponse } from "@/lib/anki/proto/anki/scheduler_pb";
import { deckSearch, errorMessage, isTyping } from "@/lib/dom";
import { localizedNumber, t, tr, trLabel } from "@/lib/i18n";
import { makeCurrent } from "@/lib/current-deck";
import { importPackage } from "@/lib/import";
import { useNav } from "@/lib/nav";
import { findDeck, getDeckTree, keys, leafName, queryClient, totals, useCurrentDeck, useDeckTree } from "@/lib/queries";
import { td } from "@/lib/strings/decks";
import { ts } from "@/lib/strings/shell";
import { removeDeck, useDeckDialogs } from "@/screens/decks/actions";
import { setCollapsed } from "@/screens/decks/collapse";
import { DeckDescription } from "@/screens/decks/DeckDescription";
import { DeckDescriptionDialog } from "@/screens/decks/DeckDescriptionDialog";
import { deckDragHandlers, useDeckDrag, useDropTarget } from "@/screens/decks/drag";
import { dayBarName, typeaheadMatch, visibleRows, type VisibleRow } from "@/screens/decks/outline";
import { DeckPhrase } from "@/screens/decks/DeckPhrase";
import { todayBar, TOP_LEVEL } from "@/screens/decks/model";
import { hasBuried, useUnbury } from "@/screens/decks/unbury";
import { emptyFilteredDeck, openCustomStudy, openFilteredDeck, rebuildFilteredDeck } from "@/screens/filtered";
import { useExport } from "@/shell/ExportDialog";
import { popupMenu, type NativeItem } from "@/shell/native-menu";
import { inspectorVisible, useShell } from "@/shell/shell-state";
import { SyncButton, ToolbarMenuButton, ToolbarSearch } from "@/shell/toolbar-parts";
import { ToolbarItems } from "@/shell/toolbar-slot";
import { openAddWindow } from "@/shell/window-bridge";

/* ------------------------------ Model ------------------------------ */

const dueOf = (node: DeckTreeNode) => node.newCount + node.learnCount + node.reviewCount;

/** Width of the window, for the Inspector's automatic visibility. */
function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return width;
}

/**
 * Cards answered today, counted by search so the figure never depends on parsing a sentence.
 * `done` leaves out those due again today, which the Deck tree counts among what is left.
 */
function useStudiedCount() {
  return useQuery({
    queryKey: ["studiedCount"],
    queryFn: async () => {
      const count = async (search: string) => (await core.searchCards({ search })).ids.length;
      const studied = await count("rated:1");
      return { studied, done: studied && (await count("rated:1 -prop:due<=0")) };
    },
  });
}

/* ------------------------------ Actions ------------------------------ */

/** Everything that can be done to a Deck: its context menu and the Deck menu in the menu bar. */
export function deckActions(node: DeckTreeNode): NativeItem[] {
  const { go } = useNav.getState();
  const dialogs = useDeckDialogs.getState();
  const fail = (error: unknown) => toast.error(errorMessage(error));
  return [
    { label: tr("decks-study"), enabled: dueOf(node) > 0, run: () => go({ name: "study", deckId: node.deckId }) },
    node.filtered
      ? { label: tr("actions-rebuild"), run: () => void rebuildFilteredDeck(node.deckId).catch(fail) }
      : { label: `${tr("actions-custom-study")}…`, run: () => openCustomStudy(node.deckId) },
    ...(node.filtered ? [{ label: tr("studying-empty"), run: () => void emptyFilteredDeck(node.deckId).catch(fail) }] : []),
    {
      label: `${tr("actions-options")}…`,
      run: () => (node.filtered ? openFilteredDeck({ deckId: node.deckId }) : go({ name: "deck-options", deckId: node.deckId })),
    },
    "-",
    { label: t("nav.browse"), run: () => go({ name: "browse", search: deckSearch(node.name) }) },
    { label: t("nav.stats"), run: () => go({ name: "stats", deckId: node.deckId }) },
    "-",
    { label: ts("rename"), run: () => dialogs.rename(node) },
    { label: td("moveTo"), run: () => dialogs.move(node) },
    ...(node.filtered ? [] : [{ label: `${tr("scheduling-description")}…`, run: () => dialogs.describe(node.deckId) }]),
    { label: `${trLabel("qt-accel-export")}…`, run: () => useExport.getState().show(node.deckId) },
    "-",
    { label: tr("actions-delete"), run: () => void removeDeck(node, "decks") },
  ];
}

/* ------------------------------ Day head ------------------------------ */

const BAR_BG = { studied: "bg-ink-3", new: "bg-new", learn: "bg-learn", due: "bg-due" } as const;
const SIGNAL_TEXT = { new: "text-new", learn: "text-learn", due: "text-due" } as const;
const COLS = "grid grid-cols-[minmax(0,1fr)_76px_76px_76px] items-center";

function TotalCell({ value, kind }: { value: number; kind: "new" | "learn" | "due" }) {
  return (
    <span className={cn("tabular text-end text-heading leading-6", value > 0 ? cn("font-semibold", SIGNAL_TEXT[kind]) : "font-normal text-ink-3")}>
      {localizedNumber(value)}
    </span>
  );
}

function TodayHead({ tree }: { tree: DeckTreeNode }) {
  const sum = totals(tree);
  const studiedQuery = useStudiedCount();
  const loaded = studiedQuery.data !== undefined;
  const { studied, done } = studiedQuery.data ?? { studied: 0, done: 0 };
  const left = sum.total > 0 ? td(sum.total === 1 ? "cardsLeftOne" : "cardsLeft", { count: localizedNumber(sum.total) }) : td("allDone");
  const segments = sum.total > 0 ? (loaded ? todayBar(done, sum) : null) : loaded && studied > 0 ? todayBar(studied, sum) : [];

  return (
    <section aria-label={left} className="flex flex-col">
      <div className={cn(COLS, "min-h-6 items-baseline px-3")}>
        <div className="flex min-w-0 items-baseline pe-3">
          <span className="tabular shrink-0 whitespace-nowrap text-heading font-semibold leading-6 text-ink">{left}</span>
          {loaded && studied > 0 && (
            <>
              <span aria-hidden className="mx-1.5 shrink-0 text-control text-ink-3">
                ·
              </span>
              <span className="tabular min-w-0 truncate whitespace-nowrap text-control font-normal text-ink-2">
                {td("studiedCount", { count: localizedNumber(studied) })}
              </span>
            </>
          )}
        </div>
        {sum.total > 0 && (
          <>
            <TotalCell value={sum.newCount} kind="new" />
            <TotalCell value={sum.learnCount} kind="learn" />
            <TotalCell value={sum.reviewCount} kind="due" />
          </>
        )}
      </div>
      {segments === null ? (
        // Keep the bar's 4px free while the studied count loads, so nothing below shifts.
        <div className="mt-2 h-1 px-3" aria-hidden />
      ) : segments.length > 0 ? (
        <div className="mt-2 px-3">
          <div role="img" aria-label={dayBarName(studied, sum)} className="flex h-1 w-full gap-0.5">
            {segments.map((part) => (
              <span
                key={part.kind}
                className={cn("min-w-[3px]", BAR_BG[part.kind])}
                style={{ flexGrow: part.value, flexBasis: 0, borderRadius: 2 }}
              />
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

/* ------------------------------ Outline ------------------------------ */

function CountCell({ value, kind }: { value: number; kind: "new" | "learn" | "due" }) {
  return (
    <span role="gridcell" className={cn("tabular text-end text-control", value > 0 ? cn("font-semibold", SIGNAL_TEXT[kind]) : "font-normal text-ink-3")}>
      {localizedNumber(value)}
    </span>
  );
}

function OutlineRow({
  row,
  selected,
  focused,
  onSelect,
  onToggle,
}: {
  row: VisibleRow;
  selected: boolean;
  focused: boolean;
  onSelect: () => void;
  onToggle: () => void;
}) {
  const { node, depth } = row;
  const drop = useDropTarget(node.deckId);
  const go = useNav((s) => s.go);
  const hasChildren = node.children.length > 0;
  const due = dueOf(node);
  const done = due === 0 && node.totalIncludingChildren > 0 && !node.filtered;

  return (
    <div
      id={`deck-${node.deckId}`}
      role="row"
      aria-selected={selected}
      aria-level={depth + 1}
      aria-expanded={hasChildren ? !node.collapsed : undefined}
      data-deck-drop={String(node.deckId)}
      {...deckDragHandlers(node, getDeckTree)}
      onMouseDown={(e) => {
        if (e.button === 0 && !(e.target as HTMLElement).closest("[data-no-select]")) onSelect();
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("[data-no-select]")) return;
        if (due > 0) go({ name: "study", deckId: node.deckId });
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onSelect();
        void popupMenu(deckActions(node));
      }}
      className={cn(
        COLS,
        "relative rounded-[8px] px-3",
        depth === 0 ? "h-9" : "h-8",
        selected ? (focused ? "bg-selected inactive:bg-selected-idle" : "bg-selected-idle") : "hover:bg-selected-idle",
        // Keyboard focus is on the outline, and shows on the row its keys act on.
        selected && "group-focus-visible/outline:shadow-ring-row",
        drop.isSource && "opacity-45",
        drop.valid && "bg-accent-soft shadow-ring-inset",
        drop.over && !drop.valid && "cursor-not-allowed",
      )}
    >
      <span role="gridcell" className="flex min-w-0 items-center gap-1" style={{ paddingInlineStart: depth * 18 }}>
        {hasChildren ? (
          <button
            type="button"
            data-no-select
            data-no-drag
            tabIndex={-1}
            aria-label={node.collapsed ? ts("expand") : ts("collapse")}
            onClick={onToggle}
            className="grid size-5 shrink-0 place-items-center rounded-[5px] text-ink-3 transition-colors duration-[var(--dur-fast)] hover:text-ink"
          >
            <ChevronRight className={cn("size-3.5 transition-transform duration-[var(--dur-fast)] ease-standard rtl:rotate-180", !node.collapsed && "rotate-90 rtl:rotate-90")} />
          </button>
        ) : (
          <span className="size-5 shrink-0" />
        )}
        {node.filtered && <Filter aria-label={td("filteredDeck")} className="size-3.5 shrink-0 text-ink-3" />}
        <span className={cn("min-w-0 truncate text-body text-ink", depth === 0 && "font-medium")} title={node.name}>
          {leafName(node.name)}
        </span>
      </span>
      {done ? (
        <span role="gridcell" className="col-span-3 flex items-center justify-end text-ink-3" title={td("done")}>
          <Check aria-hidden className="size-4" />
          <span className="sr-only">{td("done")}</span>
        </span>
      ) : (
        <>
          <CountCell value={node.newCount} kind="new" />
          <CountCell value={node.learnCount} kind="learn" />
          <CountCell value={node.reviewCount} kind="due" />
        </>
      )}
    </div>
  );
}

/** A strip at the end of the list, shown only while a Deck is being dragged. */
function TopLevelDropZone() {
  const dragging = useDeckDrag((s) => s.source !== null);
  const drop = useDropTarget(TOP_LEVEL);
  if (!dragging) return null;
  return (
    <div
      data-deck-drop="0"
      className={cn(
        "mt-1 grid h-10 place-items-center rounded-[8px] border border-dashed border-line-strong text-control text-ink-3",
        drop.valid && "border-transparent bg-accent-soft text-ink shadow-ring-inset",
      )}
    >
      {td("dropTop")}
    </div>
  );
}

/* ------------------------------ Inspector ------------------------------ */

function InspectorAction({ label, keyHint, onClick }: { label: string; keyHint?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-8 w-full items-center gap-2 rounded-[8px] px-2.5 text-start text-control font-normal text-ink outline-none transition-colors duration-[var(--dur-fast)] ease-standard hover:bg-hover active:bg-press active:duration-0 focus-visible:shadow-ring-inset"
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {keyHint && <Keys aria-hidden keys={keyHint} form="text" />}
    </button>
  );
}

function Inspector({ node, congrats, onUnbury }: { node: DeckTreeNode | undefined; congrats: CongratsInfoResponse | undefined; onUnbury: () => void }) {
  const go = useNav((s) => s.go);
  const [editing, setEditing] = useState(false);
  const deckId = node?.deckId;
  const { data: deck } = useQuery({
    queryKey: ["deck", String(deckId)],
    queryFn: () => core.getDeck({ did: deckId! }),
    enabled: deckId !== undefined,
  });

  if (!node) return <EmptyState small title={td("nothingSelected")} />;

  const parts = node.name.split("::");
  const due = dueOf(node);
  const normal = deck?.kind.case === "normal" ? deck.kind.value : undefined;
  const hasDescription = !node.filtered && !!normal?.description?.trim();
  const fail = (error: unknown) => toast.error(errorMessage(error));
  const counts = [
    { label: t("decks.newCount"), value: node.newCount, kind: "new" as const },
    { label: t("decks.learnCount"), value: node.learnCount, kind: "learn" as const },
    { label: t("decks.dueCount"), value: node.reviewCount, kind: "due" as const },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto px-5 pb-5 pt-4">
      {parts.length > 1 && <PathText name={parts.slice(0, -1).join("::")} className="mb-0.5 text-caption text-ink-3" />}
      <h2 className="line-clamp-3 text-heading font-semibold leading-6 text-ink text-balance" title={parts[parts.length - 1]}>
        {parts[parts.length - 1]}
      </h2>

      <dl className="mt-4 grid grid-cols-3 gap-2">
        {counts.map((count) => (
          <div key={count.kind} className="flex flex-col-reverse">
            <dt className="text-micro font-medium text-ink-2">{count.label}</dt>
            <dd className={cn("tabular text-headline", count.value > 0 ? cn("font-semibold", SIGNAL_TEXT[count.kind]) : "font-normal text-ink-3")}>
              {localizedNumber(count.value)}
            </dd>
          </div>
        ))}
      </dl>

      {due > 0 ? (
        <Button variant="primary" className="mt-4 w-full" onClick={() => go({ name: "study", deckId: node.deckId })}>
          <Play />
          {tr("studying-study-now")}
          <Keys keys="S" onAccent />
        </Button>
      ) : (
        <>
          <p className="mt-4 flex items-start gap-2 text-control leading-5 text-ink-2">
            <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-2" />
            <span>{congrats && congrats.learnRemaining > 0 ? td("learnBackToday") : td("comeBackTomorrow")}</span>
          </p>
          {node.filtered ? (
            <Button className="mt-3 w-full" onClick={() => void rebuildFilteredDeck(node.deckId).catch(fail)}>
              {tr("actions-rebuild")}
              <Keys keys="R" />
            </Button>
          ) : (
            <Button className="mt-3 w-full" onClick={() => openCustomStudy(node.deckId)}>
              {`${tr("actions-custom-study")}…`}
              <Keys keys="C" />
            </Button>
          )}
        </>
      )}

      <div className="-mx-2.5 mt-3 flex flex-col gap-px">
        {node.filtered ? (
          <>
            {due > 0 && <InspectorAction label={tr("actions-rebuild")} keyHint="R" onClick={() => void rebuildFilteredDeck(node.deckId).catch(fail)} />}
            <InspectorAction label={tr("studying-empty")} keyHint="E" onClick={() => void emptyFilteredDeck(node.deckId).catch(fail)} />
          </>
        ) : (
          due > 0 && <InspectorAction label={`${tr("actions-custom-study")}…`} keyHint="C" onClick={() => openCustomStudy(node.deckId)} />
        )}
        <InspectorAction
          label={`${tr("actions-options")}…`}
          keyHint="O"
          onClick={() => (node.filtered ? openFilteredDeck({ deckId: node.deckId }) : go({ name: "deck-options", deckId: node.deckId }))}
        />
        <InspectorAction label={t("nav.browse")} keyHint="B" onClick={() => go({ name: "browse", search: deckSearch(node.name) })} />
        <InspectorAction label={t("nav.stats")} keyHint="T" onClick={() => go({ name: "stats", deckId: node.deckId })} />
        {hasBuried(congrats) && <InspectorAction label={tr("studying-unbury")} keyHint="U" onClick={onUnbury} />}
        {!node.filtered && <InspectorAction label={td("editDescription")} onClick={() => setEditing(true)} />}
      </div>

      {(node.filtered || hasDescription) && (
        <div className="mt-4 border-t border-line pt-3">
          {node.filtered ? (
            <p className="text-caption leading-[18px] text-ink-2">{tr("studying-this-is-a-special-deck-for")}</p>
          ) : (
            <DeckDescription className="text-caption leading-[18px]" text={normal!.description} markdown={normal!.markdownDescription} />
          )}
        </div>
      )}
      <DeckDescriptionDialog deckId={editing ? node.deckId : null} onClose={() => setEditing(false)} />
    </div>
  );
}

/* ------------------------------ Toolbar ------------------------------ */

/**
 * `study`: the Deck its Study button opens; none while the Inspector shows its own Study Now, or without Decks.
 * `inspector`: whether the Inspector is shown; without Decks there is none.
 */
function DecksToolbar({ study, inspector }: { study?: DeckTreeNode; inspector?: boolean }) {
  const go = useNav((s) => s.go);
  const due = study ? dueOf(study) : 0;
  return (
    <ToolbarItems>
      <SyncButton />
      <ToolbarButton label={tr("actions-add")} keys="A" className="@max-[550px]/toolbar:min-w-8 @max-[550px]/toolbar:shrink" onClick={() => void openAddWindow()}>
        <Plus />
        {/* Whole or not at all: a word too long for the narrowest toolbar, as some languages have, wraps out of the box.
            That is one line of the words beside it high, so that they stand level. */}
        <span className="flex h-lh min-w-0 flex-wrap overflow-hidden before:h-lh">
          <span>{tr("actions-add")}</span>
        </span>
      </ToolbarButton>
      <ToolbarMenuButton
        label={ts("newMenu")}
        items={() => [
          { label: ts("newDeck"), run: () => useShell.getState().setCreatingDeck(true) },
          { label: ts("newFilteredDeck"), run: () => openFilteredDeck() },
          "-",
          { label: `${t("decks.import")}…`, run: () => void importPackage() },
        ]}
      >
        {ts("newMenu")}
      </ToolbarMenuButton>
      <ToolbarSearch folds />
      {study && due > 0 && (
        <ToolbarButton
          prominent
          label={ts("studyDeck", { deck: leafName(study.name) })}
          keys="S"
          onClick={() => go({ name: "study", deckId: study.deckId })}
          className="min-w-0 max-w-[264px] @min-[620px]/toolbar:shrink"
        >
          <Play />
          {/* A narrower toolbar has no room for a name that would tell Decks apart: the button says what it does, whole. */}
          <span className="@min-[620px]/toolbar:hidden">{tr("studying-study-now")}</span>
          <span className="flex min-w-0 @max-[620px]/toolbar:hidden">
            <DeckPhrase text={ts("studyDeck")} deck={leafName(study.name)} />
          </span>
        </ToolbarButton>
      )}
      {inspector !== undefined && (
        <ToolbarButton
          iconOnly
          label={inspector ? ts("hideInspector") : ts("showInspector")}
          keys="Ctrl+Alt+I"
          aria-expanded={inspector}
          aria-controls="deck-inspector"
          // The narrowest window has no room for the Inspector, and the search field needs that of its button.
          className={cn(!inspector && "@max-[700px]/toolbar:hidden")}
          onClick={() => useShell.getState().toggleInspector(inspector)}
        >
          <PanelRight />
        </ToolbarButton>
      )}
    </ToolbarItems>
  );
}

/* ------------------------------ Empty collection ------------------------------ */

function Welcome() {
  const sync = useShell((s) => s.sync);
  return (
    <div className="grid h-full place-items-center px-8">
      <div className="flex max-w-[440px] flex-col items-center text-center">
        <HayakiMark className="mb-5 size-14" />
        <h2 className="text-title font-semibold text-ink">{t("decks.empty.title")}</h2>
        <p className="mt-2 text-body leading-relaxed text-ink-2 text-balance">{td("welcomeLead")}</p>
        <div className="mt-6 flex w-[260px] flex-col gap-2">
          <Button variant="primary" onClick={() => sync?.()}>
            <RefreshCw />
            {td("syncFirst")}
          </Button>
          <Button onClick={() => void importPackage()}>
            <Download />
            {td("importPackage")}
          </Button>
          <Button variant="ghost" onClick={() => useShell.getState().setCreatingDeck(true)}>
            <FolderPlus />
            {td("createFirst")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ Screen ------------------------------ */

export function DecksScreen({ initialDeckId }: { initialDeckId?: bigint } = {}) {
  const { data: tree, isPending, error, refetch } = useDeckTree();
  const { data: current } = useCurrentDeck();
  const go = useNav((s) => s.go);
  const inspectorMode = useShell((s) => s.inspector);
  const windowWidth = useWindowWidth();
  const showInspector = inspectorVisible(inspectorMode, windowWidth);
  const outline = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [selectedId, setSelectedId] = useState<bigint | undefined>(initialDeckId);
  const typeahead = useRef({ text: "", at: 0 });

  const rows = useMemo(() => visibleRows(tree), [tree]);
  const decks = tree?.children ?? [];
  const isEmpty = decks.reduce((n, d) => n + d.totalIncludingChildren, 0) === 0 && decks.length <= 1;

  const selected = selectedId !== undefined ? findDeck(tree, selectedId) : undefined;

  // The selection becomes the current Deck, as Anki's overview makes it. Quietly, so moving
  // through the list does not refresh every query; only what reads the current Deck refreshes.
  const commit = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The Deck this list is making current, until the core has it. */
  const making = useRef<bigint | null>(null);
  const select = useCallback((id: bigint) => {
    setSelectedId(id);
    making.current = id;
    clearTimeout(commit.current);
    commit.current = setTimeout(() => {
      void makeCurrent(id, { quiet: true })
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: ["congrats", "decks"] });
          return queryClient.invalidateQueries({ queryKey: keys.currentDeck });
        })
        .catch(() => undefined)
        .finally(() => {
          if (making.current === id) making.current = null;
        });
    }, 120);
  }, []);
  useEffect(() => () => clearTimeout(commit.current), []);

  // The selection starts at the current Deck (or the one asked for) and falls back to the first
  // row, which then becomes current too, so the Deck menu and the Inspector name the same Deck.
  useEffect(() => {
    if (!tree) return;
    if (selectedId !== undefined && findDeck(tree, selectedId)) return;
    if (current && findDeck(tree, current.id)) setSelectedId(current.id);
    else if (rows[0]) select(rows[0].node.deckId);
  }, [tree, current, rows, selectedId, select]);

  // Undo can change the current Deck: a deleted one comes back as current, and is selected again.
  const known = useRef(current?.id);
  useEffect(() => {
    if (!tree || !current || known.current === current.id) return;
    const first = known.current === undefined;
    if (!first && making.current === null && !findDeck(tree, current.id)) return; // The list is still being read.
    known.current = current.id;
    if (!first && making.current === null) setSelectedId(current.id);
  }, [tree, current]);

  // Another screen asked for a Deck (a link to its old overview): select it here.
  const pending = useShell((s) => s.pendingDeck);
  useEffect(() => {
    if (pending === null) return;
    select(pending);
    useShell.getState().selectDeck(null);
  }, [pending, select]);

  // The core's buried and learning checks read the current Deck, which the selection is.
  const { data: congrats } = useQuery({
    queryKey: ["congrats", "decks", String(selectedId)],
    queryFn: () => core.congratsInfo(),
    enabled: selectedId !== undefined && current?.id === selectedId,
  });
  const unbury = useUnbury(selectedId, congrats);

  const toggle = (node: DeckTreeNode, collapsed = !node.collapsed) => void setCollapsed(node.deckId, collapsed);

  // Keep the selected row in view, and give the outline focus when the area opens.
  useEffect(() => {
    if (selectedId !== undefined) document.getElementById(`deck-${selectedId}`)?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);
  const hasRows = rows.length > 0;
  useEffect(() => {
    if (hasRows && (document.activeElement === document.body || document.activeElement === null)) {
      // Nobody pressed a key yet, so the focus is not drawn.
      outline.current?.focus({ preventScroll: true, focusVisible: false });
    }
  }, [hasRows]);

  const onOutlineKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const index = rows.findIndex((r) => r.node.deckId === selectedId);
    const row = rows[index];
    // ⌘⌫ deletes, as in Finder; the notice offers Undo.
    if ((e.metaKey || e.ctrlKey) && e.key === "Backspace") {
      if (row) void removeDeck(row.node, "decks");
      e.preventDefault();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const move = (to: number) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, to))];
      if (next) select(next.node.deckId);
    };
    switch (e.key) {
      case "ArrowDown":
        move(index + 1);
        break;
      case "ArrowUp":
        move(index < 0 ? 0 : index - 1);
        break;
      case "Home":
        move(0);
        break;
      case "End":
        move(rows.length - 1);
        break;
      case "ArrowRight":
        if (!row || row.node.children.length === 0) return;
        if (row.node.collapsed) toggle(row.node, false);
        else move(index + 1);
        break;
      case "ArrowLeft":
        if (!row) return;
        if (row.node.children.length > 0 && !row.node.collapsed) toggle(row.node, true);
        else if (row.parent !== null) select(row.parent);
        break;
      case "Enter":
        if (row && dueOf(row.node) > 0) go({ name: "study", deckId: row.node.deckId });
        break;
      case "Delete":
        if (row) void removeDeck(row.node, "decks");
        break;
      case "m":
        if (row) useDeckDialogs.getState().move(row.node);
        break;
      default: {
        // Type-ahead. Letters that are commands here (Anki's keys) stay commands.
        if (e.key.length !== 1 || e.key === " " || "scobteurfmdaySCOBTEURFMDAY/?".includes(e.key)) return;
        const now = Date.now();
        const state = typeahead.current;
        state.text = now - state.at > 900 ? e.key : state.text + e.key;
        state.at = now;
        const hit = typeaheadMatch(rows, index, state.text);
        if (hit) select(hit.node.deckId);
        break;
      }
    }
    e.preventDefault();
  };

  // Anki's overview keys, on the selected Deck.
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target, e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector("[role=dialog], [role=menu]")) return;
      const fail = (error: unknown) => toast.error(errorMessage(error));
      const node = selected;
      let handled = true;
      switch (e.key) {
        case "s":
          if (node && dueOf(node) > 0) go({ name: "study", deckId: node.deckId });
          break;
        case "b":
          go({ name: "browse", search: node ? deckSearch(node.name) : "" });
          break;
        case "o":
          if (node?.filtered) openFilteredDeck({ deckId: node.deckId });
          else if (node) go({ name: "deck-options", deckId: node.deckId });
          break;
        case "c":
          if (node && !node.filtered) openCustomStudy(node.deckId);
          break;
        case "r":
          if (node?.filtered) void rebuildFilteredDeck(node.deckId).catch(fail);
          break;
        case "e":
          if (node?.filtered) void emptyFilteredDeck(node.deckId).catch(fail);
          break;
        case "t":
          go({ name: "stats", deckId: node?.deckId });
          break;
        case "u":
          unbury.request();
          break;
        case "f":
          openFilteredDeck();
          break;
        default:
          handled = false;
      }
      if (handled) e.preventDefault();
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [selected, go, unbury]);

  if (error) {
    return (
      <>
        <DecksToolbar inspector={showInspector} />
        <LoadError error={error} onRetry={() => void refetch()} />
      </>
    );
  }
  if (isPending || !tree) {
    return (
      <>
        <DecksToolbar inspector={showInspector} />
        <div role="status" aria-label={t("common.loading")} className="grid h-full place-items-center">
          <LateSpinner className="size-5" />
        </div>
      </>
    );
  }
  if (isEmpty) {
    return (
      <>
        <DecksToolbar />
        <Welcome />
      </>
    );
  }

  return (
    <div className="relative isolate flex h-full min-h-0 overflow-hidden">
      <DecksToolbar study={showInspector ? undefined : selected} inspector={showInspector} />
      <div data-drag-scroll className="min-w-0 flex-1 overflow-y-auto">
        <div className="flex max-w-[1120px] flex-col gap-3 px-6 pb-10 pt-4">
          <TodayHead tree={tree} />
          <div
            ref={outline}
            role="treegrid"
            aria-label={t("nav.decks")}
            aria-activedescendant={selected ? `deck-${selected.deckId}` : undefined}
            tabIndex={0}
            onKeyDown={onOutlineKey}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onMouseDown={() => outline.current?.focus({ preventScroll: true })}
            className="group/outline outline-none"
          >
            <div role="row" className={cn(COLS, "sticky top-0 z-10 h-7 border-b border-line bg-bg px-3 text-micro font-semibold text-ink-3")}>
              <span role="columnheader" className="ps-6">
                {tr("decks-deck")}
              </span>
              <span role="columnheader" className="text-end">
                {t("decks.newCount")}
              </span>
              <span role="columnheader" className="text-end">
                {t("decks.learnCount")}
              </span>
              <span role="columnheader" className="text-end">
                {t("decks.dueCount")}
              </span>
            </div>
            <div className="mt-1 flex flex-col gap-px">
              {rows.map((row) => (
                <OutlineRow
                  key={String(row.node.deckId)}
                  row={row}
                  selected={row.node.deckId === selectedId}
                  focused={focused}
                  onSelect={() => select(row.node.deckId)}
                  onToggle={() => toggle(row.node)}
                />
              ))}
            </div>
            <TopLevelDropZone />
          </div>
        </div>
      </div>
      <SidePane id="deck-inspector" open={showInspector} size={300} windowWidth={windowWidth} label={td("inspector")} className="border-s border-line bg-surface-2">
        <Inspector node={selected} congrats={congrats} onUnbury={unbury.request} />
      </SidePane>
      {unbury.dialog}
    </div>
  );
}

/** The New Deck prompt, opened from the toolbar, the File menu and the empty collection. */
export function NewDeckHost() {
  const open = useShell((s) => s.creatingDeck);
  const close = () => useShell.getState().setCreatingDeck(false);
  return (
    <PromptDialog
      open={open}
      title={t("decks.create")}
      initial=""
      confirm={t("decks.create")}
      label={tr("decks-new-deck-name")}
      hint={t("decks.nameHint")}
      onClose={close}
      onSubmit={async (name) => {
        const deck = await core.newDeck();
        deck.name = name;
        await core.addDeck(deck, { origin: "decks" });
      }}
    />
  );
}
