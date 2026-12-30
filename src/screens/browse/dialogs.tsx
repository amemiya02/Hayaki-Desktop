// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The browser's small dialogs, worded like Anki's (`aqt/forms/*.ui`). `about`
 * says under the title what they act on.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";

import { TagEditor, type TagEditorHandle } from "@/components/editor/TagEditor";
import { normalizeTag } from "@/components/editor/tags";
import { Button, Checkbox, cn, Dialog, NumberField, SelectField, Spinner, TextField } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import { ConfigKey_String } from "@/lib/anki/proto/anki/config_pb";
import { ScheduleCardsAsNewRequest_Context } from "@/lib/anki/proto/anki/scheduler_pb";
import { localeCompare, tr, trLabel } from "@/lib/i18n";
import { tb } from "@/lib/strings/browse";

import { plainLabel } from "./search";
import { MOST_READ, readTags } from "./selected";

import { errorMessage, isComposing } from "@/lib/dom";

export const errorText = errorMessage;

/** Runs a dialog's submit, closing on success and reporting failures. */
function useSubmit(onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      onClose();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function Footer({ busy, label, disabled, onCancel, onConfirm }: { busy: boolean; label: string; disabled?: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <>
      <Button onClick={onCancel}>{tr("actions-cancel")}</Button>
      <Button variant="primary" disabled={busy || disabled} onClick={onConfirm}>
        {busy && <Spinner className="text-on-accent" />}
        {label}
      </Button>
    </>
  );
}

export function FieldLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-caption font-medium text-ink-2">
      {children}
    </label>
  );
}

/* ------------------------------ Change Deck ------------------------------ */

export function ChangeDeckDialog({ about, onClose, onSubmit }: { about: string; onClose: () => void; onSubmit: (deckId: bigint) => Promise<void> }) {
  const { data } = useQuery({
    // Not the scope bar's ["browse", "deckNames"]: that one holds names only, filtered Decks too.
    queryKey: ["browse", "deckNames", "normal"],
    queryFn: () => core.getDeckNames({ skipEmptyDefault: true, includeFiltered: false }),
  });
  const [filter, setFilter] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const { busy, run } = useSubmit(onClose);

  const decks = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return [...(data?.entries ?? [])]
      .filter((d) => !needle || d.name.toLowerCase().includes(needle))
      .sort((a, b) => localeCompare(a.name, b.name));
  }, [data, filter]);

  useEffect(() => setActive(0), [filter]);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const chosen = decks[active];
  const submit = () => chosen && run(() => onSubmit(chosen.id));

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tr("browsing-change-deck")}
      description={about}
      width={460}
      footer={<Footer busy={busy} label={tr("browsing-move-cards")} disabled={!chosen} onCancel={onClose} onConfirm={submit} />}
    >
      <FieldLabel htmlFor="browse-deck-filter">{plainLabel(tr("browsing-move-cards-to-deck"))}</FieldLabel>
      <TextField
        id="browse-deck-filter"
        autoFocus
        value={filter}
        placeholder={plainLabel(tr("decks-filter"))}
        onChange={(e) => setFilter(e.target.value)}
        onKeyDown={(e) => {
          if (isComposing(e.nativeEvent)) return;
          if (e.key === "ArrowDown") (e.preventDefault(), setActive((i) => Math.min(decks.length - 1, i + 1)));
          if (e.key === "ArrowUp") (e.preventDefault(), setActive((i) => Math.max(0, i - 1)));
          if (e.key === "Enter") (e.preventDefault(), void submit());
        }}
        role="combobox"
        aria-expanded
        aria-controls="browse-deck-list"
        aria-activedescendant={chosen ? `browse-deck-${chosen.id}` : undefined}
      />
      <div
        ref={list}
        id="browse-deck-list"
        role="listbox"
        className="mt-2 h-[280px] overflow-auto rounded-[10px] border border-line bg-surface p-1"
      >
        {!data && (
          <div className="grid h-full place-items-center">
            <Spinner />
          </div>
        )}
        {decks.map((deck, i) => (
          <div
            key={String(deck.id)}
            id={`browse-deck-${deck.id}`}
            data-index={i}
            role="option"
            aria-selected={i === active}
            onMouseMove={() => setActive(i)}
            onClick={() => setActive(i)}
            onDoubleClick={() => void run(() => onSubmit(deck.id))}
            title={deck.name}
            className={cn(
              "flex h-8 items-center truncate rounded-[6px] px-2.5 text-control text-ink",
              i === active && "bg-accent-soft text-accent-ink",
            )}
          >
            <span className="truncate">{deck.name}</span>
          </div>
        ))}
      </div>
    </Dialog>
  );
}

/* ------------------------------ Tags ------------------------------ */

export function TagsDialog({
  about,
  remove,
  noteIds,
  onClose,
  onSubmit,
}: {
  about: string;
  remove: boolean;
  noteIds: bigint[];
  onClose: () => void;
  onSubmit: (tags: string) => Promise<void>;
}) {
  const editor = useRef<TagEditorHandle>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const { busy, run } = useSubmit(onClose);
  const submit = (all: string[]) => all.length > 0 && void run(() => onSubmit(all.join(" ")));

  // Only a tag some selected Note has can be removed. They are offered from the first Notes read on.
  // With too many Notes to read, every tag of the collection is offered, as in Add Tags.
  const present = useRef(new Set<string>());
  useEffect(() => {
    if (!remove) return;
    let open = true;
    void readTags(noteIds, present.current, () => !open).catch(() => undefined);
    return () => {
      open = false;
    };
  }, [remove, noteIds]);
  const completePresent = async (text: string) =>
    (await core.completeTag({ input: text, matchLimit: 100_000 })).tags.filter((tag) => present.current.has(tag.toLowerCase())).slice(0, 12);

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !editor.current?.closeCompletions() && onClose()}
      title={plainLabel(tr(remove ? "browsing-remove-tags" : "browsing-add-tags2"))}
      description={about}
      footer={
        <Footer
          busy={busy}
          label={remove ? tr("actions-remove-tag") : tr("actions-add")}
          disabled={!tags.length && !normalizeTag(typed)}
          onCancel={onClose}
          onConfirm={() => submit(editor.current!.commit())}
        />
      }
    >
      <FieldLabel htmlFor="browse-tags">{plainLabel(tr(remove ? "browsing-enter-tags-to-delete" : "browsing-enter-tags-to-add"))}</FieldLabel>
      <TagEditor
        ref={editor}
        id="browse-tags"
        tags={tags}
        onChange={setTags}
        onTyping={setTyped}
        complete={remove && noteIds.length <= MOST_READ ? completePresent : undefined}
        onSubmit={submit}
      />
    </Dialog>
  );
}

/* ------------------------------ Set Due Date ------------------------------ */

export function SetDueDialog({
  about,
  count,
  context = "browser",
  onClose,
  onSubmit,
}: {
  about?: string;
  count: number;
  context?: "browser" | "reviewer";
  onClose: () => void;
  onSubmit: (days: string) => Promise<void>;
}) {
  const [days, setDays] = useState("");
  const field = useRef<HTMLInputElement>(null);
  /** Typing has begun, so the last value used no longer replaces the field's. */
  const typed = useRef(false);
  const { busy, run } = useSubmit(onClose);
  useEffect(() => {
    void core
      .getConfigString({
        key: context === "reviewer" ? ConfigKey_String.SET_DUE_REVIEWER : ConfigKey_String.SET_DUE_BROWSER,
      })
      .then((last) => {
        if (typed.current) return;
        flushSync(() => setDays(last.val));
        if (document.activeElement === field.current) field.current?.select();
      })
      .catch(() => undefined);
  }, [context]);
  const submit = () => days.trim() && run(() => onSubmit(days.trim()));
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tr("actions-set-due-date")}
      description={about}
      footer={<Footer busy={busy} label={tr("actions-set-due-date")} disabled={!days.trim()} onCancel={onClose} onConfirm={submit} />}
    >
      <FieldLabel htmlFor="set-due-days">{tr("scheduling-set-due-date-prompt", { cards: count })}</FieldLabel>
      <TextField
        ref={field}
        id="set-due-days"
        autoFocus
        value={days}
        onCompositionStart={() => (typed.current = true)}
        onChange={(e) => {
          typed.current = true;
          setDays(e.target.value);
        }}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => e.key === "Enter" && !isComposing(e.nativeEvent) && void submit()}
        className="tabular"
        spellCheck={false}
      />
      <p className="mt-2 whitespace-pre-line text-caption leading-relaxed text-ink-3">{tr("scheduling-set-due-date-prompt-hint")}</p>
    </Dialog>
  );
}

/* ------------------------------ Reset (Forget) ------------------------------ */

export function ForgetDialog({
  about,
  count = 1,
  context = "browser",
  onClose,
  onSubmit,
}: {
  about?: string;
  count?: number;
  context?: "browser" | "reviewer";
  onClose: () => void;
  onSubmit: (restorePosition: boolean, resetCounts: boolean) => Promise<void>;
}) {
  const [restore, setRestore] = useState(true);
  const [reset, setReset] = useState(false);
  const { busy, run } = useSubmit(onClose);
  useEffect(() => {
    void core
      .scheduleCardsAsNewDefaults({
        context: context === "reviewer" ? ScheduleCardsAsNewRequest_Context.REVIEWER : ScheduleCardsAsNewRequest_Context.BROWSER,
      })
      .then((d) => {
        setRestore(d.restorePosition);
        setReset(d.resetCounts);
      })
      .catch(() => undefined);
  }, [context]);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tr("actions-forget-card")}
      description={about}
      footer={
        <Footer
          busy={busy}
          label={count === 1 ? tr("actions-forget-card") : tb("resetCards", { count })}
          onCancel={onClose}
          onConfirm={() => void run(() => onSubmit(restore, reset))}
        />
      }
    >
      <Checkbox checked={restore} onChange={setRestore}>
        {tr("scheduling-restore-position")}
      </Checkbox>
      <Checkbox checked={reset} onChange={setReset}>
        {tr("scheduling-reset-counts")}
      </Checkbox>
    </Dialog>
  );
}

/* ------------------------------ Reposition ------------------------------ */

export interface RepositionValues {
  start: number;
  step: number;
  randomize: boolean;
  shift: boolean;
}

export function RepositionDialog({
  count,
  queue,
  onClose,
  onSubmit,
}: {
  /** The new Cards among the selected ones. */
  count: number;
  queue: { top: number; bottom: number } | null;
  onClose: () => void;
  onSubmit: (values: RepositionValues) => Promise<void>;
}) {
  const [order, setOrder] = useState({ start: 0, step: 1 });
  /** The values before they are rendered: one Enter in a field commits and submits. */
  const latest = useRef(order);
  const change = (part: Partial<typeof order>) => setOrder((latest.current = { ...latest.current, ...part }));
  const [randomize, setRandomize] = useState(false);
  const [shift, setShift] = useState(false);
  const { busy, run } = useSubmit(onClose);
  useEffect(() => {
    void core
      .repositionDefaults()
      .then((d) => {
        setRandomize(d.random);
        setShift(d.shift);
      })
      .catch(() => undefined);
  }, []);
  const submit = () => run(() => onSubmit({ ...latest.current, randomize, shift }));
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tr("browsing-reposition-new-cards")}
      description={tb(count === 1 ? "newCardsSelectedOne" : "newCardsSelected", { count })}
      footer={
        <Footer busy={busy} label={count === 1 ? tr("actions-reposition") : tb("repositionCards", { count })} onCancel={onClose} onConfirm={() => void submit()} />
      }
    >
      {queue && (
        <p className="tabular mb-3 text-caption leading-relaxed text-ink-2">
          {tr("browsing-queue-top", { val: queue.top })}
          <br />
          {tr("browsing-queue-bottom", { val: queue.bottom })}
        </p>
      )}
      <div
        className="flex gap-6"
        // The field has committed by the time its Enter gets here.
        onKeyDown={(e) => e.key === "Enter" && e.target instanceof HTMLInputElement && !isComposing(e.nativeEvent) && void submit()}
      >
        <div>
          <FieldLabel htmlFor="browse-start">{plainLabel(tr("browsing-start-position"))}</FieldLabel>
          <NumberField id="browse-start" label={plainLabel(tr("browsing-start-position"))} max={1_000_000} value={order.start} onChange={(start) => change({ start })} />
        </div>
        <div>
          <FieldLabel htmlFor="browse-step">{plainLabel(tr("browsing-step"))}</FieldLabel>
          <NumberField id="browse-step" label={plainLabel(tr("browsing-step"))} min={1} max={10_000} value={order.step} onChange={(step) => change({ step })} />
        </div>
      </div>
      <div className="mt-3">
        <Checkbox checked={randomize} onChange={setRandomize}>
          {tr("browsing-randomize-order")}
        </Checkbox>
        <Checkbox checked={shift} onChange={setShift}>
          {tr("browsing-shift-position-of-existing-cards")}
        </Checkbox>
      </div>
    </Dialog>
  );
}

/* ------------------------------ Find and Replace ------------------------------ */

export interface FindReplaceValues {
  find: string;
  replace: string;
  /** null for all fields, "" for tags, otherwise a field name. */
  field: string | null;
  selectedOnly: boolean;
  matchCase: boolean;
  regex: boolean;
}

export function FindReplaceDialog({
  about,
  noteIds,
  onClose,
  onSubmit,
}: {
  about: string;
  noteIds: bigint[];
  onClose: () => void;
  onSubmit: (values: FindReplaceValues) => Promise<void>;
}) {
  const { data: fields } = useQuery({
    queryKey: ["browse", "fieldNames", noteIds.length, String(noteIds[0] ?? "")],
    queryFn: async () => (await core.fieldNamesForNotes({ nids: noteIds })).fields,
    enabled: noteIds.length > 0,
  });
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [field, setField] = useState("__all__");
  const [selectedOnly, setSelectedOnly] = useState(noteIds.length > 0);
  const [ignoreCase, setIgnoreCase] = useState(true);
  const [regex, setRegex] = useState(false);
  const { busy, run } = useSubmit(onClose);
  const submit = () =>
    run(() =>
      onSubmit({
        find,
        replace,
        field: field === "__all__" ? null : field === "__tags__" ? "" : field,
        selectedOnly,
        matchCase: !ignoreCase,
        regex,
      }),
    );
  const enter = (e: KeyboardEvent) => e.key === "Enter" && !isComposing(e.nativeEvent) && void submit();
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tr("browsing-find-and-replace")}
      description={selectedOnly ? about : tr("browsing-whole-collection")}
      width={480}
      footer={<Footer busy={busy} label={trLabel("qt-accel-find-and-replace")} onCancel={onClose} onConfirm={() => void submit()} />}
    >
      <div className="grid gap-3">
        <div>
          <FieldLabel htmlFor="browse-find">{plainLabel(tr("browsing-find"))}</FieldLabel>
          <TextField id="browse-find" autoFocus value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={enter} spellCheck={false} />
        </div>
        <div>
          <FieldLabel htmlFor="browse-replace">{plainLabel(tr("browsing-replace-with"))}</FieldLabel>
          <TextField id="browse-replace" value={replace} onChange={(e) => setReplace(e.target.value)} onKeyDown={enter} spellCheck={false} />
        </div>
        <div>
          <FieldLabel htmlFor="browse-in">{plainLabel(tr("browsing-in"))}</FieldLabel>
          <SelectField id="browse-in" value={field} onChange={(e) => setField(e.target.value)}>
            <option value="__all__">{tr("browsing-all-fields")}</option>
            <option value="__tags__">{tr("editing-tags")}</option>
            {(fields ?? []).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </SelectField>
        </div>
      </div>
      <div className="mt-3">
        <Checkbox checked={selectedOnly} onChange={setSelectedOnly} disabled={noteIds.length === 0}>
          {tr("browsing-selected-notes-only")}
        </Checkbox>
        <Checkbox checked={ignoreCase} onChange={setIgnoreCase}>
          {tr("browsing-ignore-case")}
        </Checkbox>
        <Checkbox checked={regex} onChange={setRegex}>
          {tr("browsing-treat-input-as-regular-expression")}
        </Checkbox>
      </div>
    </Dialog>
  );
}

/* ------------------------------ Saved search name ------------------------------ */

export function SaveSearchDialog({ onClose, onSubmit }: { onClose: () => void; onSubmit: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const { busy, run } = useSubmit(onClose);
  const submit = () => name.trim() && run(() => onSubmit(name.trim()));
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tr("browsing-sidebar-save-current-search")}
      footer={<Footer busy={busy} label={tr("actions-save")} disabled={!name.trim()} onCancel={onClose} onConfirm={submit} />}
    >
      <FieldLabel htmlFor="browse-save-name">{tr("browsing-please-give-your-filter-a-name")}</FieldLabel>
      <TextField
        id="browse-save-name"
        autoFocus
        value={name}
        placeholder={tb("searchName")}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !isComposing(e.nativeEvent) && void submit()}
      />
    </Dialog>
  );
}

/* ------------------------------ Rename with parents ------------------------------ */
