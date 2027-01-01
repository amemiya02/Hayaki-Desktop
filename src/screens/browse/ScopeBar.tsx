// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The 36 px scope bar under Browse's toolbar (DESIGN.md › Layout):
 * Deck, Note Type, Card State, Flag, Added and Today pop-ups, each owning one
 * clause of the search (and clearing in place on hover/focus), then Save Search
 * and View at the end. The app sidebar's Searches, Tags and Note Types are the
 * sources; this bar narrows what they show.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookmarkCheck, BookmarkPlus, ChevronDown, Columns3, Flag, FlagOff, Pencil, RotateCcw, Trash2, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { PathText } from "@/components/path-text";
import { ToolbarButton } from "@/components/toolbar";
import { cn, keepFocusTaken, Menu, MenuCheckItem, MenuContent, MenuItem, MenuSeparator, MenuTrigger, PromptDialog, SubMenu, Tooltip } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import { SearchNode_CardState } from "@/lib/anki/proto/anki/search_pb";
import { errorMessage } from "@/lib/dom";
import { direction, tr, trLabel } from "@/lib/i18n";
import { tb } from "@/lib/strings/browse";

import { FLAG_KEYS } from "./config";
import { deleteSavedSearch, renameSavedSearch, useSavedSearches } from "./saved-searches";
import { clauseOf, multiValue, OVERDUE, TODAY_KINDS, type ClauseKind } from "./scope";
import { negated, nodes, type NodeInit } from "./search";
import { setFlagName } from "./sidebar-ops";

interface Props {
  /** The search the table shows, as the core writes it. */
  search: string;
  /** Replaces the clause of `kind` with `node`, or removes it. */
  onClause: (kind: ClauseKind, node: NodeInit | null) => void;
  /** Removes every clause of the given kinds (used when clearing Today in place). */
  onClearClauses?: (kinds: readonly ClauseKind[]) => void;
  /** Moves keyboard focus back to the table after picking or clearing a scope filter. */
  onFocusTable?: () => void;
  onSave: () => void;
  flagLabels: string[] | undefined;
  /** What View holds. */
  view: ReactNode;
}

const STATES: { value: string; state: SearchNode_CardState; label: () => string; colour: string }[] = [
  { value: "new", state: SearchNode_CardState.NEW, label: () => tr("actions-new"), colour: "text-new" },
  { value: "learn", state: SearchNode_CardState.LEARN, label: () => tr("scheduling-learning"), colour: "text-learn" },
  { value: "review", state: SearchNode_CardState.REVIEW, label: () => tr("browsing-sidebar-card-state-review"), colour: "text-due" },
  { value: "due", state: SearchNode_CardState.DUE, label: () => tb("stateDue"), colour: "text-due" },
  { value: "suspended", state: SearchNode_CardState.SUSPENDED, label: () => tr("browsing-suspended"), colour: "text-suspended" },
  { value: "buried", state: SearchNode_CardState.BURIED, label: () => tr("browsing-buried"), colour: "text-buried" },
];

const ADDED_DAYS = [1, 7, 30];

/** Anki's Today searches (the browser sidebar's Today), each its own clause, as the core writes them. */
const TODAY: { kind: ClauseKind; term: string; node: () => NodeInit; label: () => string }[] = [
  { kind: "dueToday", term: "prop:due=0", node: nodes.dueToday, label: () => tr("browsing-sidebar-due-today") },
  { kind: "edited", term: "edited:1", node: nodes.editedToday, label: () => tr("browsing-edited-today") },
  { kind: "rated", term: "rated:1", node: nodes.studiedToday, label: () => tr("browsing-studied-today") },
  { kind: "introduced", term: "introduced:1", node: nodes.firstReview, label: () => tr("browsing-sidebar-first-review") },
  { kind: "resched", term: "resched:1", node: nodes.rescheduled, label: () => tr("browsing-sidebar-rescheduled") },
  { kind: "rated", term: "rated:1:1", node: nodes.againToday, label: () => tr("browsing-again-today") },
  { kind: "overdue", term: OVERDUE, node: nodes.overdue, label: () => tr("browsing-sidebar-overdue") },
];

function addedLabel(days: number): string {
  return days === 1 ? tr("browsing-today") : tr("scheduling-time-span-days", { amount: days });
}

function flagIcon(n: number) {
  return <Flag style={{ color: `var(--flag-${n})`, fill: `var(--flag-${n})` }} />;
}

export function ScopeBar({ search, onClause, onClearClauses, onFocusTable, onSave, flagLabels, view }: Props) {
  const client = useQueryClient();
  const [renamingFlag, setRenamingFlag] = useState<number | null>(null);
  const [renamingSaved, setRenamingSaved] = useState<string | null>(null);
  const { data: decks } = useQuery({
    queryKey: ["browse", "deckNames"],
    queryFn: async () => (await core.getDeckNames({ skipEmptyDefault: true, includeFiltered: true })).entries.map((e) => e.name),
  });
  const { data: notetypes } = useQuery({
    queryKey: ["browse", "notetypes"],
    queryFn: async () => (await core.getNotetypeNames()).entries.map((e) => e.name),
  });
  const { data: savedSearches } = useSavedSearches();

  const deck = clauseOf(search, "deck");
  const notetype = clauseOf(search, "notetype");
  const state = clauseOf(search, "state");
  const flag = clauseOf(search, "flag");
  const added = clauseOf(search, "added");
  const todayOn = TODAY.filter((item) => clauseOf(search, item.kind)?.term === item.term);

  const flagName = (n: number) => flagLabels?.[n - 1] ?? tr(FLAG_KEYS[n - 1]);
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  /** What a clause the pop-up cannot name reads as: the term itself, as typed. */
  const asTyped = (c: { term: string }) => c.term;
  const byId = (c: { term: string }, keyword: string) => new RegExp(`^-?"?${keyword}:`, "i").test(c.term);

  const deckName = (() => {
    if (!deck || (!deck.negated && deck.value === "*")) return undefined;
    if (deck.negated || byId(deck, "did")) return asTyped(deck);
    return same(deck.value, "current") ? tr("browsing-current-deck") : deck.value;
  })();
  const deckValue = deckName ? (deckName.includes("::") ? <PathText name={deckName} title="" /> : deckName) : undefined;
  const notetypeValue = !notetype ? undefined : notetype.negated || byId(notetype, "mid") ? asTyped(notetype) : notetype.value;
  const stateItem = state && !state.negated ? STATES.find((s) => s.value === state.value.toLowerCase()) : undefined;
  const stateValue = !state ? undefined : stateItem ? stateItem.label() : asTyped(state);
  const flagNumber = flag ? Number(flag.value) : Number.NaN;
  const flagValue = !flag
    ? undefined
    : flag.negated && flagNumber === 0
      ? tr("browsing-any-flag")
      : !flag.negated && flagNumber === 0
        ? tr("browsing-no-flag")
        : !flag.negated && flagNumber >= 1 && flagNumber <= 7
          ? flagName(flagNumber)
          : asTyped(flag);
  const addedDays = added && !added.negated ? Number(added.value) : Number.NaN;
  const addedValue = !added ? undefined : Number.isInteger(addedDays) && addedDays > 0 ? addedLabel(addedDays) : asTyped(added);
  const todayValue = multiValue(todayOn.map((item) => item.label()));

  const renamed = (flagLabels ?? []).map((label, i) => label !== tr(FLAG_KEYS[i]));
  const deckAny = !deck?.owned || deck.value === "*";

  const trimmed = search.trim();
  const savedMatch = useMemo(() => (trimmed ? (savedSearches?.find((s) => s.search === trimmed) ?? null) : null), [savedSearches, trimmed]);

  const renameFlag = async (n: number, name: string) => {
    try {
      await setFlagName(n, name);
      await client.invalidateQueries({ queryKey: ["browse", "flagLabels"] });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const clearToday = () => {
    if (onClearClauses) onClearClauses(TODAY_KINDS);
    else for (const item of todayOn) onClause(item.kind, null);
  };

  const stripRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ start: false, end: false });
  const measureFade = () => {
    const el = stripRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    if (max <= 1) {
      setFade((prev) => (prev.start || prev.end ? { start: false, end: false } : prev));
      return;
    }
    const pos = Math.abs(el.scrollLeft);
    const start = pos > 1;
    const end = pos < max - 1;
    setFade((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  };
  useLayoutEffect(() => {
    measureFade();
    const el = stripRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measureFade);
    observer.observe(el);
    return () => observer.disconnect();
  }, [search]);

  const fadeMask = (() => {
    if (!fade.start && !fade.end) return undefined;
    const dir = direction() === "rtl" ? "to left" : "to right";
    if (fade.start && fade.end) return `linear-gradient(${dir}, transparent, black 20px, black calc(100% - 20px), transparent)`;
    if (fade.end) return `linear-gradient(${dir}, black calc(100% - 20px), transparent)`;
    return `linear-gradient(${dir}, transparent, black 20px)`;
  })();

  return (
    <div role="group" aria-label={tb("scope")} className="@container flex h-9 shrink-0 items-center gap-1 border-b border-line bg-bg ps-2 pe-3">
      {/* The six scope pop-ups scroll horizontally if a very narrow window or wide sidebar runs out of room, never wrapping or overflowing. */}
      <div
        ref={stripRef}
        onScroll={measureFade}
        style={fadeMask ? { maskImage: fadeMask, WebkitMaskImage: fadeMask } : undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <ScopePop
          label={tr("decks-deck")}
          value={deckValue}
          valueTitle={deckName}
          onClear={!deckAny ? () => onClause("deck", null) : undefined}
          onFocusTable={onFocusTable}
        >
          {(pick) => (
            <>
              <Any checked={deckAny} onSelect={() => pick(() => onClause("deck", null))} />
              <MenuCheckItem checked={deck !== null && !deck.negated && same(deck.value, "current")} onSelect={() => pick(() => onClause("deck", nodes.deck("current")))}>
                {tr("browsing-current-deck")}
              </MenuCheckItem>
              {(decks ?? []).length > 0 && <MenuSeparator />}
              <div className="max-h-[60vh] overflow-y-auto">
                {(decks ?? []).map((name) => {
                  const parts = name.split("::");
                  return (
                    <MenuCheckItem key={name} checked={deck !== null && !deck.negated && same(deck.value, name)} onSelect={() => pick(() => onClause("deck", nodes.deck(name)))}>
                      <span className="truncate" title={name} style={{ paddingInlineStart: (parts.length - 1) * 14 }}>
                        {parts[parts.length - 1]}
                      </span>
                    </MenuCheckItem>
                  );
                })}
              </div>
            </>
          )}
        </ScopePop>

        <ScopePop
          label={tr("notetypes-notetype")}
          value={notetypeValue}
          valueTitle={notetypeValue}
          onClear={notetype?.owned ? () => onClause("notetype", null) : undefined}
          onFocusTable={onFocusTable}
        >
          {(pick) => (
            <>
              <Any checked={!notetype?.owned} onSelect={() => pick(() => onClause("notetype", null))} />
              {(notetypes ?? []).length > 0 && <MenuSeparator />}
              <div className="max-h-[60vh] overflow-y-auto">
                {(notetypes ?? []).map((name) => (
                  <MenuCheckItem key={name} checked={notetype !== null && !notetype.negated && same(notetype.value, name)} onSelect={() => pick(() => onClause("notetype", nodes.notetype(name)))}>
                    {name}
                  </MenuCheckItem>
                ))}
              </div>
            </>
          )}
        </ScopePop>

        <ScopePop
          label={tr("browsing-sidebar-card-state")}
          value={stateValue}
          valueTitle={stateValue}
          onClear={state?.owned ? () => onClause("state", null) : undefined}
          onFocusTable={onFocusTable}
        >
          {(pick) => (
            <>
              <Any checked={!state?.owned} onSelect={() => pick(() => onClause("state", null))} withIcons />
              <MenuSeparator />
              {STATES.map((s) => (
                <MenuCheckItem
                  key={s.value}
                  checked={stateItem === s}
                  onSelect={() => pick(() => onClause("state", nodes.cardState(s.state)))}
                  icon={<span aria-hidden className={cn("mx-[3px] size-2.5 shrink-0 rounded-full bg-current", s.colour)} />}
                >
                  {s.label()}
                </MenuCheckItem>
              ))}
            </>
          )}
        </ScopePop>

        <ScopePop
          label={tr("browsing-flag")}
          value={flagValue}
          valueTitle={flagValue}
          onClear={flag?.owned ? () => onClause("flag", null) : undefined}
          onFocusTable={onFocusTable}
        >
          {(pick) => (
            <>
              <Any checked={!flag?.owned} onSelect={() => pick(() => onClause("flag", null))} withIcons />
              <MenuSeparator />
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <MenuCheckItem key={n} checked={!!flag && !flag.negated && flagNumber === n} onSelect={() => pick(() => onClause("flag", nodes.flag(n)))} icon={flagIcon(n)}>
                  {flagName(n)}
                </MenuCheckItem>
              ))}
              <MenuSeparator />
              <MenuCheckItem checked={!!flag && flag.negated && flagNumber === 0} onSelect={() => pick(() => onClause("flag", negated(nodes.flag(0))))} icon={<Flag />}>
                {tr("browsing-any-flag")}
              </MenuCheckItem>
              <MenuCheckItem checked={!!flag && !flag.negated && flagNumber === 0} onSelect={() => pick(() => onClause("flag", nodes.flag(0)))} icon={<FlagOff />}>
                {tr("browsing-no-flag")}
              </MenuCheckItem>
              <MenuSeparator />
              <SubMenu label={tr("actions-rename")} icon={<Pencil />}>
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <MenuItem key={n} onSelect={() => setRenamingFlag(n)}>
                    {flagIcon(n)}
                    {flagName(n)}
                  </MenuItem>
                ))}
              </SubMenu>
              {renamed.some(Boolean) && (
                <SubMenu label={tb("resetName")} icon={<RotateCcw />}>
                  {renamed.map((r, i) =>
                    r ? (
                      <MenuItem key={i} onSelect={() => void renameFlag(i + 1, "")}>
                        {flagIcon(i + 1)}
                        {`${flagName(i + 1)} → ${tr(FLAG_KEYS[i])}`}
                      </MenuItem>
                    ) : null,
                  )}
                </SubMenu>
              )}
            </>
          )}
        </ScopePop>

        <ScopePop
          label={tb("added")}
          value={addedValue}
          valueTitle={addedValue}
          onClear={added?.owned ? () => onClause("added", null) : undefined}
          onFocusTable={onFocusTable}
        >
          {(pick) => (
            <>
              <Any checked={!added?.owned} onSelect={() => pick(() => onClause("added", null))} />
              <MenuSeparator />
              {ADDED_DAYS.map((days) => (
                <MenuCheckItem key={days} checked={addedDays === days} onSelect={() => pick(() => onClause("added", { filter: { case: "addedInDays", value: days } }))}>
                  {addedLabel(days)}
                </MenuCheckItem>
              ))}
            </>
          )}
        </ScopePop>

        <ScopePop
          label={tr("browsing-today")}
          value={todayValue}
          valueTitle={todayOn.map((item) => item.label()).join(", ") || undefined}
          onClear={todayOn.length > 0 ? clearToday : undefined}
          onFocusTable={onFocusTable}
        >
          {(pick) => (
            <>
              <Any checked={todayOn.length === 0} onSelect={() => pick(clearToday)} />
              <MenuSeparator />
              {TODAY.map((item) => {
                const on = todayOn.includes(item);
                return (
                  <MenuCheckItem key={item.term} keepOpen checked={on} onSelect={() => onClause(item.kind, on ? null : item.node())}>
                    {item.label()}
                  </MenuCheckItem>
                );
              })}
            </>
          )}
        </ScopePop>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {savedMatch ? (
          <Menu>
            <Tooltip content={savedMatch.name}>
              <MenuTrigger asChild>
                <button
                  type="button"
                  aria-label={savedMatch.name}
                  className="inline-flex h-[26px] w-[26px] shrink-0 select-none items-center justify-center rounded-[6px] text-ink transition-colors duration-[var(--dur-fast)] hover:bg-hover active:bg-press active:duration-0 [&[aria-expanded=true]]:bg-selected [&_svg]:size-4"
                >
                  <BookmarkCheck aria-hidden className="[&_path:first-child]:fill-current [&_path:last-child]:stroke-bg" />
                </button>
              </MenuTrigger>
            </Tooltip>
            <MenuContent sideOffset={8}>
              <MenuItem onSelect={() => setRenamingSaved(savedMatch.name)}>
                <Pencil />
                {tr("actions-rename")}
              </MenuItem>
              <MenuItem
                danger
                onSelect={() => {
                  void deleteSavedSearch(savedMatch.name).catch((error) => toast.error(errorMessage(error)));
                }}
              >
                <Trash2 />
                {tr("actions-delete")}
              </MenuItem>
            </MenuContent>
          </Menu>
        ) : trimmed ? (
          <button
            type="button"
            onClick={onSave}
            aria-label={tr("browsing-sidebar-save-current-search")}
            title={tr("browsing-sidebar-save-current-search")}
            className="inline-flex h-[26px] shrink-0 select-none items-center gap-1.5 whitespace-nowrap rounded-[6px] px-2 text-caption font-medium text-ink-2 transition-colors duration-[var(--dur-fast)] hover:bg-hover hover:text-ink active:bg-press active:duration-0 [&_svg]:size-4"
          >
            <BookmarkPlus aria-hidden />
            <span className="hidden @[640px]:inline">{tr("browsing-sidebar-save-current-search")}</span>
          </button>
        ) : (
          <ToolbarButton iconOnly label={tr("browsing-sidebar-save-current-search")} className="h-[26px] w-[26px] rounded-[6px]" onClick={onSave}>
            <BookmarkPlus />
          </ToolbarButton>
        )}

        <Menu>
          <MenuTrigger asChild>
            <ToolbarButton iconOnly label={trLabel("qt-accel-view")} className="h-[26px] w-[26px] rounded-[6px]">
              <Columns3 />
            </ToolbarButton>
          </MenuTrigger>
          <MenuContent sideOffset={8}>{view}</MenuContent>
        </Menu>
      </div>

      <PromptDialog
        open={renamingFlag !== null}
        title={tr("actions-rename")}
        label={tr("browsing-flag")}
        initial={renamingFlag !== null ? flagName(renamingFlag) : ""}
        confirm={tr("actions-rename")}
        onClose={() => setRenamingFlag(null)}
        onSubmit={async (name) => {
          if (renamingFlag !== null) await renameFlag(renamingFlag, name);
        }}
      />

      <PromptDialog
        open={renamingSaved !== null}
        title={tr("actions-rename")}
        label={tb("searchName")}
        initial={renamingSaved ?? ""}
        confirm={tr("actions-rename")}
        onClose={() => setRenamingSaved(null)}
        onSubmit={async (name) => {
          if (renamingSaved !== null) await renameSavedSearch(renamingSaved, name);
        }}
      />
    </div>
  );
}

function ScopePop({
  label,
  value,
  valueTitle,
  onClear,
  onFocusTable,
  children,
}: {
  label: string;
  value: ReactNode | undefined;
  valueTitle?: string;
  onClear?: () => void;
  onFocusTable?: () => void;
  children: (pick: (action: () => void) => void) => ReactNode;
}) {
  const picked = useRef(false);
  const pick = (action: () => void) => {
    picked.current = true;
    action();
  };
  const set = value !== undefined;

  return (
    <Menu>
      <div
        className={cn(
          "group/scope relative inline-flex h-[26px] shrink-0 items-center rounded-[6px] text-caption",
          set && "bg-selected",
        )}
      >
        <MenuTrigger asChild>
          <button
            type="button"
            title={set ? (valueTitle ? `${label}: ${valueTitle}` : label) : undefined}
            className={cn(
              "inline-flex h-full select-none items-center gap-1 whitespace-nowrap rounded-[6px] text-caption outline-none transition-colors duration-[var(--dur-fast)] hover:bg-hover active:bg-press active:duration-0 focus-visible:shadow-ring-inset",
              set
                ? "ps-2 pe-6"
                : "px-2 text-ink-2 hover:text-ink [&[aria-expanded=true]]:bg-selected [&[aria-expanded=true]]:text-ink",
            )}
          >
            <span className={cn("shrink-0", set && "text-ink-3")}>{label}</span>
            {set ? (
              <span className="max-w-[140px] truncate font-medium text-ink">{value}</span>
            ) : (
              <ChevronDown aria-hidden className="size-3 shrink-0 text-ink-3" />
            )}
          </button>
        </MenuTrigger>
        {set && (
          <ChevronDown
            aria-hidden
            className={cn(
              "pointer-events-none absolute end-1.5 top-1/2 size-3 -translate-y-1/2 text-ink-3",
              onClear && "group-hover/scope:hidden group-focus-within/scope:hidden",
            )}
          />
        )}
        {set && onClear && (
          <button
            type="button"
            aria-label={tb("clearScope", { label })}
            title={tb("clearScope", { label })}
            onClick={(e) => {
              e.stopPropagation();
              onClear();
              onFocusTable?.();
            }}
            className="absolute end-1 top-1/2 hidden size-4 -translate-y-1/2 place-items-center rounded-[4px] text-ink-3 outline-none transition-colors duration-[var(--dur-fast)] hover:bg-hover hover:text-ink active:bg-press active:duration-0 focus-visible:shadow-ring-inset group-hover/scope:grid group-focus-within/scope:grid"
          >
            <X aria-hidden className="size-3" />
          </button>
        )}
      </div>
      <MenuContent
        sideOffset={8}
        align="start"
        onCloseAutoFocus={(e) => {
          if (picked.current) {
            picked.current = false;
            e.preventDefault();
            onFocusTable?.();
          } else {
            keepFocusTaken(e);
          }
        }}
      >
        {children(pick)}
      </MenuContent>
    </Menu>
  );
}

/** The first choice of every pop-up: no clause of its kind. In a menu of icons it keeps their column. */
function Any({ checked, onSelect, withIcons }: { checked: boolean; onSelect: () => void; withIcons?: boolean }) {
  return (
    <MenuCheckItem checked={checked} onSelect={onSelect} icon={withIcons ? <span aria-hidden className="size-4 shrink-0" /> : undefined}>
      {tb("scopeAny")}
    </MenuCheckItem>
  );
}
