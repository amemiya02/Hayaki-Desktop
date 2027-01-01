// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The 36 px scope bar under Browse's toolbar (DESIGN.md › Layout):
 * Deck, Note Type, Card State, Flag and Added pop-ups, each owning one clause
 * of the search, then Save Current Search and View, how the table looks. The
 * app sidebar's Searches, Tags and Note Types are the sources; this bar
 * narrows what they show.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookmarkPlus, Columns3, Flag, FlagOff, Pencil, RotateCcw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { PopUpButton, ToolbarButton } from "@/components/toolbar";
import { cn, Menu, MenuCheckItem, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, PromptDialog, SubMenu } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import { SearchNode_CardState } from "@/lib/anki/proto/anki/search_pb";
import { tr, trLabel } from "@/lib/i18n";
import { tb } from "@/lib/strings/browse";

import { FLAG_KEYS } from "./config";
import { negated, nodes, type NodeInit } from "./search";
import { clauseOf, OVERDUE, type ClauseKind } from "./scope";
import { setFlagName } from "./sidebar-ops";

interface Props {
  /** The search the table shows, as the core writes it. */
  search: string;
  /** Replaces the clause of `kind` with `node`, or removes it. */
  onClause: (kind: ClauseKind, node: NodeInit | null) => void;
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

export function ScopeBar({ search, onClause, onSave, flagLabels, view }: Props) {
  const client = useQueryClient();
  const [renaming, setRenaming] = useState<number | null>(null);
  const { data: decks } = useQuery({
    queryKey: ["browse", "deckNames"],
    queryFn: async () => (await core.getDeckNames({ skipEmptyDefault: true, includeFiltered: true })).entries.map((e) => e.name),
  });
  const { data: notetypes } = useQuery({
    queryKey: ["browse", "notetypes"],
    queryFn: async () => (await core.getNotetypeNames()).entries.map((e) => e.name),
  });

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

  const deckValue = (() => {
    if (!deck || (!deck.negated && deck.value === "*")) return undefined;
    if (deck.negated || byId(deck, "did")) return asTyped(deck);
    return same(deck.value, "current") ? tr("browsing-current-deck") : deck.value;
  })();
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

  const renamed = (flagLabels ?? []).map((label, i) => label !== tr(FLAG_KEYS[i]));

  // Any is checked while the pop-up has no choice of its own; an exclusion typed into the
  // search still shows as the pop-up's value, and stays whatever is chosen there.
  const deckAny = !deck?.owned || deck.value === "*";

  const rename = async (n: number, name: string) => {
    try {
      await setFlagName(n, name);
      await client.invalidateQueries({ queryKey: ["browse", "flagLabels"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div role="group" aria-label={tb("scope")} className="@container flex h-9 shrink-0 items-center gap-0.5 border-b border-line bg-bg px-2">
      <Pop label={tr("decks-deck")} value={deckValue}>
        <Any checked={deckAny} onSelect={() => onClause("deck", null)} />
        <MenuCheckItem checked={deck !== null && !deck.negated && same(deck.value, "current")} onSelect={() => onClause("deck", nodes.deck("current"))}>
          {tr("browsing-current-deck")}
        </MenuCheckItem>
        {(decks ?? []).length > 0 && <MenuSeparator />}
        <div className="max-h-[60vh] overflow-y-auto">
          {(decks ?? []).map((name) => {
            const parts = name.split("::");
            return (
              <MenuCheckItem key={name} checked={deck !== null && !deck.negated && same(deck.value, name)} onSelect={() => onClause("deck", nodes.deck(name))}>
                <span className="truncate" title={name} style={{ paddingInlineStart: (parts.length - 1) * 14 }}>
                  {parts[parts.length - 1]}
                </span>
              </MenuCheckItem>
            );
          })}
        </div>
      </Pop>

      <Pop label={tr("notetypes-notetype")} value={notetypeValue}>
        <Any checked={!notetype?.owned} onSelect={() => onClause("notetype", null)} />
        {(notetypes ?? []).length > 0 && <MenuSeparator />}
        <div className="max-h-[60vh] overflow-y-auto">
          {(notetypes ?? []).map((name) => (
            <MenuCheckItem key={name} checked={notetype !== null && !notetype.negated && same(notetype.value, name)} onSelect={() => onClause("notetype", nodes.notetype(name))}>
              {name}
            </MenuCheckItem>
          ))}
        </div>
      </Pop>

      <Pop label={tr("browsing-sidebar-card-state")} value={stateValue}>
        <Any checked={!state?.owned} onSelect={() => onClause("state", null)} withIcons />
        <MenuSeparator />
        {STATES.map((s) => (
          <MenuCheckItem
            key={s.value}
            checked={stateItem === s}
            onSelect={() => onClause("state", nodes.cardState(s.state))}
            icon={<span aria-hidden className={cn("mx-[3px] size-2.5 shrink-0 rounded-full bg-current", s.colour)} />}
          >
            {s.label()}
          </MenuCheckItem>
        ))}
      </Pop>

      <Pop label={tr("browsing-flag")} value={flagValue}>
        <Any checked={!flag?.owned} onSelect={() => onClause("flag", null)} withIcons />
        <MenuSeparator />
        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
          <MenuCheckItem key={n} checked={!!flag && !flag.negated && flagNumber === n} onSelect={() => onClause("flag", nodes.flag(n))} icon={flagIcon(n)}>
            {flagName(n)}
          </MenuCheckItem>
        ))}
        <MenuSeparator />
        <MenuCheckItem checked={!!flag && flag.negated && flagNumber === 0} onSelect={() => onClause("flag", negated(nodes.flag(0)))} icon={<Flag />}>
          {tr("browsing-any-flag")}
        </MenuCheckItem>
        <MenuCheckItem checked={!!flag && !flag.negated && flagNumber === 0} onSelect={() => onClause("flag", nodes.flag(0))} icon={<FlagOff />}>
          {tr("browsing-no-flag")}
        </MenuCheckItem>
        <MenuSeparator />
        <SubMenu label={tr("actions-rename")} icon={<Pencil />}>
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <MenuItem key={n} onSelect={() => setRenaming(n)}>
              {flagIcon(n)}
              {flagName(n)}
            </MenuItem>
          ))}
        </SubMenu>
        {renamed.some(Boolean) && (
          <SubMenu label={tb("resetName")} icon={<RotateCcw />}>
            {renamed.map((r, i) =>
              r ? (
                <MenuItem key={i} onSelect={() => void rename(i + 1, "")}>
                  {flagIcon(i + 1)}
                  {`${flagName(i + 1)} → ${tr(FLAG_KEYS[i])}`}
                </MenuItem>
              ) : null,
            )}
          </SubMenu>
        )}
      </Pop>

      <Pop label={tb("added")} value={addedValue}>
        <Any checked={!added?.owned} onSelect={() => onClause("added", null)} />
        <MenuSeparator />
        {ADDED_DAYS.map((days) => (
          <MenuCheckItem key={days} checked={addedDays === days} onSelect={() => onClause("added", { filter: { case: "addedInDays", value: days } })}>
            {addedLabel(days)}
          </MenuCheckItem>
        ))}
        <MenuSeparator />
        <MenuLabel>{tr("browsing-today")}</MenuLabel>
        {TODAY.map((item) => {
          const on = todayOn.includes(item);
          return (
            <MenuCheckItem key={item.term} keepOpen checked={on} onSelect={() => onClause(item.kind, on ? null : item.node())}>
              {item.label()}
            </MenuCheckItem>
          );
        })}
      </Pop>

      <button
        type="button"
        onClick={onSave}
        aria-label={tr("browsing-sidebar-save-current-search")}
        title={tr("browsing-sidebar-save-current-search")}
        className="ms-auto inline-flex h-[26px] shrink-0 select-none items-center gap-1.5 whitespace-nowrap rounded-[6px] px-2 text-control text-ink-2 transition-colors duration-[var(--dur-fast)] hover:bg-hover hover:text-ink active:bg-press [&_svg]:size-4"
      >
        <BookmarkPlus aria-hidden />
        <span className="hidden @[760px]:inline">{tr("browsing-sidebar-save-current-search")}</span>
      </button>

      <Menu>
        <MenuTrigger asChild>
          <ToolbarButton iconOnly label={trLabel("qt-accel-view")} className="h-[26px] rounded-[6px]">
            <Columns3 />
          </ToolbarButton>
        </MenuTrigger>
        <MenuContent sideOffset={8}>{view}</MenuContent>
      </Menu>

      <PromptDialog
        open={renaming !== null}
        title={tr("actions-rename")}
        label={tr("browsing-flag")}
        initial={renaming !== null ? flagName(renaming) : ""}
        confirm={tr("actions-rename")}
        onClose={() => setRenaming(null)}
        onSubmit={async (name) => {
          if (renaming !== null) await rename(renaming, name);
        }}
      />
    </div>
  );
}

function Pop({ label, value, children }: { label: string; value: string | undefined; children: ReactNode }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <PopUpButton height="bar" label={label} value={value} />
      </MenuTrigger>
      <MenuContent sideOffset={8} align="start">{children}</MenuContent>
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
