// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Study Deck (`/`): type to filter every Deck, Enter opens its overview.
 * Add makes a new Deck from the filter or the selected name and opens that.
 * Upstream: `aqt/studydeck.py`, `main.py` `onStudyDeck`.
 */
import { useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { Dialog as RadixDialog } from "radix-ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { create } from "zustand";

import { Keys } from "@/components/keys";
import { PathText } from "@/components/path-text";
import { Button, cn, Dialog, dialogSurface, LoadError, ModalContent, Scrim, Spinner, TextField } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { DeckTreeNode } from "@/lib/anki/proto/anki/decks_pb";
import { makeCurrent } from "@/lib/current-deck";
import { isComposing } from "@/lib/dom";
import { localizedNumber, t, tr, trLabel } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { useDeckTree } from "@/lib/queries";
import { ts } from "@/lib/strings/shell";

import { useScrollFade } from "./scroll-fade";
import { initialRow, matchesDeck, moveRow, newDeckDefault, rowForDigit } from "./study-deck";

const useStudyDeck = create<{ open: boolean }>(() => ({ open: false }));

export function openStudyDeck(): void {
  useStudyDeck.setState({ open: true });
}

interface Entry {
  id: bigint;
  name: string;
}

interface DeckCounts {
  newCount: number;
  learnCount: number;
  reviewCount: number;
}

const ZERO_COUNTS: DeckCounts = { newCount: 0, learnCount: 0, reviewCount: 0 };

function indexCounts(node: DeckTreeNode | undefined, out = new Map<bigint, DeckCounts>()): Map<bigint, DeckCounts> {
  for (const child of node?.children ?? []) {
    out.set(child.deckId, { newCount: child.newCount, learnCount: child.learnCount, reviewCount: child.reviewCount });
    indexCounts(child, out);
  }
  return out;
}

export function StudyDeckHost() {
  const open = useStudyDeck((s) => s.open);
  return open ? <StudyDeckDialog onClose={() => useStudyDeck.setState({ open: false })} /> : null;
}

function StudyDeckDialog({ onClose }: { onClose: () => void }) {
  const go = useNav((s) => s.go);
  const [filter, setFilter] = useState("");
  const [row, setRow] = useState(0);
  const [adding, setAdding] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const { data: tree } = useDeckTree();
  const countsById = useMemo(() => indexCounts(tree), [tree]);

  // Filtered Decks are included, and an empty Default Deck is not, as upstream.
  const decks = useQuery({
    queryKey: ["studyDeckNames"],
    queryFn: async (): Promise<{ entries: Entry[]; current: string | null }> => {
      const [names, current] = await Promise.all([core.getDeckNames({ skipEmptyDefault: true, includeFiltered: true }), core.getCurrentDeck()]);
      return { entries: names.entries.map((e) => ({ id: e.id, name: e.name })), current: current.name };
    },
    gcTime: 0,
  });

  const entries = decks.data?.entries;
  const shown = useMemo(() => (entries ?? []).filter((e) => matchesDeck(e.name, filter)), [entries, filter]);
  const names = useMemo(() => shown.map((e) => e.name), [shown]);
  const [fadeRef, fadeStyle] = useScrollFade(`${filter}:${shown.length}`);
  const setListRef = useCallback(
    (node: HTMLUListElement | null) => {
      list.current = node;
      fadeRef(node);
    },
    [fadeRef],
  );

  // The current Deck is selected on opening; typing selects the first match.
  const focus = filter === "" ? (decks.data?.current ?? null) : null;
  useEffect(() => setRow(initialRow(names, focus)), [names, focus]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [row, names]);

  const study = async (entry: Entry | undefined) => {
    if (!entry) {
      toast(tr("decks-please-select-something"));
      return;
    }
    setBusy(true);
    try {
      await makeCurrent(entry.id);
      onClose();
      go({ name: "deck", deckId: entry.id });
    } catch (error) {
      setBusy(false);
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const create = async () => {
    const name = adding?.trim();
    if (!name) return;
    setBusy(true);
    try {
      const deck = await core.newDeck();
      deck.name = name;
      const out = await core.addDeck(deck, { origin: "decks" });
      await makeCurrent(out.id);
      onClose();
      go({ name: "deck", deckId: out.id });
    } catch (error) {
      setBusy(false);
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const startAdding = () => setAdding(newDeckDefault(names, row, filter));

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Enter that confirms an IME candidate must not act on the field.
    if (isComposing(e.nativeEvent)) return;
    if (adding !== null) {
      if (e.key === "Enter") {
        e.preventDefault();
        void create();
      }
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setRow((r) => moveRow(r, e.key === "ArrowDown" ? 1 : -1, shown.length));
    } else if (mod && e.key.toLowerCase() === "n") {
      e.preventDefault();
      startAdding();
    } else if (mod && rowForDigit(e.key, shown.length) !== null) {
      e.preventDefault();
      setRow(rowForDigit(e.key, shown.length)!);
    } else if (e.key === "Enter") {
      e.preventDefault();
      void study(shown[row]);
    }
  };

  const title = trLabel("qt-misc-study-deck");

  if (adding !== null) {
    return (
      <Dialog
        open
        onOpenChange={(o) => !o && onClose()}
        title={tr("decks-create-deck")}
        description={t("decks.nameHint")}
        footer={
          <>
            <Button onClick={() => setAdding(null)} disabled={busy}>
              {tr("actions-cancel")}
            </Button>
            <Button variant="primary" onClick={() => void create()} disabled={busy || !adding.trim()}>
              {tr("decks-create-deck")}
            </Button>
          </>
        }
      >
        <div onKeyDown={onKeyDown}>
          <label className="mb-1.5 block text-control text-ink-2" htmlFor="study-deck-new">
            {tr("decks-new-deck-name").replace(/:\s*$/, "")}
          </label>
          <TextField id="study-deck-new" autoFocus value={adding} onChange={(e) => setAdding(e.target.value)} />
        </div>
      </Dialog>
    );
  }

  return (
    <RadixDialog.Root open onOpenChange={(o) => !o && onClose()}>
      <RadixDialog.Portal>
        <Scrim />
        <ModalContent
          aria-label={title}
          className={cn(dialogSurface, "top-[14vh] w-[600px] translate-y-0 overflow-hidden")}
        >
          <RadixDialog.Title className="sr-only">{title}</RadixDialog.Title>
          <RadixDialog.Description className="sr-only">{ts("studyDeckFilter")}</RadixDialog.Description>
          <div onKeyDown={onKeyDown}>
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Search className="size-4 shrink-0 text-ink-3" />
              <input
                autoFocus
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={ts("studyDeckFilter")}
                aria-label={ts("studyDeckFilter")}
                role="combobox"
                aria-expanded
                aria-controls="study-deck-list"
                aria-activedescendant={shown[row] ? `study-deck-${shown[row].id}` : undefined}
                className="h-12 flex-1 bg-transparent text-title font-normal text-ink outline-none placeholder:text-ink-3 focus-visible:outline-none"
              />
              <Keys keys="Esc" />
            </div>
            {decks.isPending ? (
              <div className="grid h-[180px] place-items-center">
                <Spinner />
              </div>
            ) : decks.isError ? (
              <LoadError className="h-[180px]" error={decks.error} onRetry={() => void decks.refetch()} />
            ) : shown.length === 0 ? (
              <p className="flex h-[72px] items-center justify-center px-3 text-center text-control text-ink-3">{ts("studyDeckNone")}</p>
            ) : (
              <ul
                ref={setListRef}
                id="study-deck-list"
                role="listbox"
                aria-label={title}
                style={fadeStyle}
                className="max-h-[min(56vh,436px)] overflow-y-auto scroll-py-2 p-1.5"
              >
                {shown.map((entry, i) => {
                  const counts = countsById.get(entry.id) ?? ZERO_COUNTS;
                  return (
                    <li
                      key={String(entry.id)}
                      id={`study-deck-${entry.id}`}
                      role="option"
                      aria-selected={i === row}
                      onClick={() => setRow(i)}
                      onDoubleClick={() => void study(entry)}
                      className={cn(
                        "flex h-9 cursor-default items-center gap-3 rounded-[8px] px-2.5 text-body text-ink",
                        i === row ? "bg-highlight" : "hover:bg-hover",
                      )}
                    >
                      <PathText name={entry.name} className="min-w-0 flex-1" />
                      <span className="tabular grid shrink-0 grid-cols-[52px_52px_52px] items-center text-end text-control">
                        <span className={counts.newCount > 0 ? "font-semibold text-new" : "font-normal text-ink-3"}>
                          {localizedNumber(counts.newCount)}
                        </span>
                        <span className={counts.learnCount > 0 ? "font-semibold text-learn" : "font-normal text-ink-3"}>
                          {localizedNumber(counts.learnCount)}
                        </span>
                        <span className={counts.reviewCount > 0 ? "font-semibold text-due" : "font-normal text-ink-3"}>
                          {localizedNumber(counts.reviewCount)}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
              <Button size="sm" variant="ghost" onClick={startAdding} disabled={busy || decks.isPending} title={tr("decks-add-new-deck-ctrlandn")}>
                <Plus />
                {tr("actions-add")}
                <Keys keys="Ctrl+N" />
              </Button>
              <Button size="sm" variant="primary" className="ms-auto" onClick={() => void study(shown[row])} disabled={busy || shown.length === 0}>
                {tr("decks-study")}
                <Keys keys="Enter" onAccent />
              </Button>
            </div>
          </div>
        </ModalContent>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
