// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Edits one existing Note in place, as Anki's editor does in Browse and Edit
 * Current: changes save on their own shortly after typing stops, when a field
 * loses focus, and before another Note is shown.
 */
import { Check, CircleAlert, ImagePlus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button, cn, LateSpinner, LoadError, Spinner, Tooltip } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { Note } from "@/lib/anki/proto/anki/notes_pb";
import type { Notetype } from "@/lib/anki/proto/anki/notetypes_pb";
import { isGone, onCollectionChange } from "@/lib/anki/transport";
import { tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { EDITOR_ORIGIN, openDraft, type NoteDraft, type SaveState } from "@/lib/note-draft";
import { ts } from "@/lib/strings/shell";
import { cardCount, te } from "@/lib/strings/editor";

import { FieldsCheckNotice, useFieldsCheck } from "./FieldsCheck";
import { FieldsEditor, type FieldsEditorHandle } from "./FieldsEditor";
import { isImageOcclusion } from "./markup";
import { sameTags } from "./tags";

/** The mask and image fields of an Image Occlusion Note Type, as the engine reports them. */
function useHiddenIoFields(notetype: Notetype | null): number[] | undefined {
  const io = !!notetype && isImageOcclusion(notetype);
  const { data } = useQuery({
    queryKey: ["ioFields", String(notetype?.id ?? 0)],
    queryFn: () => core.getImageOcclusionFields({ notetypeId: notetype!.id }),
    enabled: io,
  });
  if (!io || !data?.fields) return undefined;
  return [data.fields.occlusions, data.fields.image];
}

type Phase = "loading" | "ready" | "error" | "deleted";

interface Loaded {
  note: Note;
  notetype: Notetype;
  cards: number;
}

/** A Note ready to be edited: as it was read, with the draft its edits go to. */
export interface OpenNote extends Loaded {
  draft: NoteDraft;
}

export async function loadNote(noteId: bigint): Promise<Loaded> {
  const note = await core.getNote({ nid: noteId });
  const [notetype, cards] = await Promise.all([
    core.getNotetype({ ntid: note.notetypeId }),
    core.cardsOfNote({ nid: noteId }),
  ]);
  return { note, notetype, cards: cards.cids.length };
}

function sameFields(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((f, i) => f === b[i]);
}

export function NoteEditor({
  noteId,
  opened,
  autoFocus = false,
  className,
}: {
  noteId: bigint;
  /** The Note, when it has been read already: it is there from the first frame. */
  opened?: OpenNote;
  /** Puts the caret in the first field once the Note is shown. */
  autoFocus?: boolean;
  className?: string;
}) {
  const [phase, setPhase] = useState<Phase>(opened ? "ready" : "loading");
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState<OpenNote | null>(opened ?? null);
  const [fields, setFields] = useState<string[]>(() => [...(opened?.draft.fields ?? [])]);
  const [tags, setTags] = useState<string[]>(() => [...(opened?.draft.tags ?? [])]);
  const [save, setSave] = useState<SaveState>("idle");
  const [attempt, setAttempt] = useState(0);

  const editor = useRef<FieldsEditorHandle>(null);
  const composing = useRef(false);
  /** The edits of the Note on screen; they save on their own. */
  const draft = useRef<NoteDraft | null>(null);

  const show = useCallback((value: Loaded, of: NoteDraft) => {
    const { fields, tags } = of;
    setLoaded({ ...value, draft: of });
    // The same text keeps its array, so the fields and the caret stay put.
    setFields((shown) => (sameFields(shown, fields) ? shown : [...fields]));
    setTags((shown) => (sameTags(shown, tags) ? shown : [...tags]));
  }, []);

  // Load the Note; it is saved when another is shown or the editor closes.
  useEffect(() => {
    let live = true;
    const start = (value: Loaded, of: NoteDraft) => {
      of.attach({ onState: setSave, composing: () => composing.current, onAppend: (next) => setFields([...next]) });
      draft.current = of;
      show(value, of);
      setPhase("ready");
      // Left unsaved the last time it was open: try again.
      if (of.unsaved) void of.flush();
    };
    setSave("idle");
    if (opened) start(opened, opened.draft);
    else {
      setPhase((p) => (p === "ready" ? "ready" : "loading"));
      loadNote(noteId)
        .then((value) => live && start(value, openDraft(value.note)))
        .catch((err: unknown) => {
          if (!live) return;
          setLoaded(null);
          setError(err instanceof Error ? err.message : String(err));
          setPhase(isGone(err) ? "deleted" : "error");
        });
    }
    return () => {
      live = false;
      const left = draft.current;
      draft.current = null;
      void left?.leave().then((stored) => {
        if (!stored) toast.error(te("notSaved"), { description: te("leftUnsaved") });
      });
    };
  }, [noteId, opened, attempt, show]);

  // Changes made elsewhere (undo, find and replace, another window) are shown
  // unless there are edits here still waiting to be saved.
  useEffect(() => {
    return onCollectionChange(({ changes, origin }) => {
      if (origin === EDITOR_ORIGIN) return;
      if (!changes.note && !changes.noteText && !changes.notetype && !changes.card) return;
      const shown = draft.current;
      if (!shown || shown.unsaved) return;
      const { version } = shown;
      loadNote(noteId)
        .then((value) => {
          if (draft.current === shown && shown.accept(value.note, version)) show(value, shown);
        })
        .catch((err: unknown) => {
          if (draft.current === shown && isGone(err)) setPhase("deleted");
        });
    });
  }, [noteId, show]);

  const check = useFieldsCheck(noteId, loaded?.note.notetypeId, fields);
  const hiddenIoFields = useHiddenIoFields(loaded?.notetype ?? null);

  useEffect(() => {
    if (autoFocus && phase === "ready") editor.current?.focusField(0);
  }, [autoFocus, phase, noteId]);

  if (phase === "loading" && !loaded) {
    return (
      <div className={cn("grid h-full place-items-center", className)}>
        <LateSpinner className="size-5" />
      </div>
    );
  }

  if (phase === "deleted") {
    return <p className={cn("grid h-full place-items-center px-8 text-center text-control text-ink-2", className)}>{tr("adding-note-deleted")}</p>;
  }
  if (phase === "error" || !loaded) {
    return <LoadError className={className} title={te("loadFailed")} error={error} onRetry={() => setAttempt((n) => n + 1)} />;
  }

  const { notetype, cards } = loaded;

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)} inert={phase === "loading"}>
      <div className="flex h-[var(--inspector-head-h,32px)] shrink-0 items-center gap-2 border-b border-line bg-surface-2 px-5 text-caption">
        <span className="truncate font-medium text-ink" title={notetype.name}>
          {notetype.name}
        </span>
        <span aria-hidden className="text-ink-3">
          ·
        </span>
        <span className="shrink-0 text-ink-3 tabular">{cardCount(cards)}</span>
        <SaveStatus state={save} />
      </div>
      {isImageOcclusion(notetype) && (
        <div className="flex shrink-0 items-center gap-3 border-b border-line-soft px-5 py-2.5">
          <Button
            size="sm"
            variant="primary"
            onClick={() => useNav.getState().go({ name: "image-occlusion", mode: { kind: "edit", noteId: loaded.note.id } })}
          >
            <ImagePlus />
            {ts("editImageOcclusion")}
          </Button>
        </div>
      )}
      <FieldsEditor
        key={String(loaded.note.id)}
        ref={editor}
        // The masks and the image are edited in the Image Occlusion editor.
        hiddenFields={hiddenIoFields}
        className="flex-1"
        mode="edit"
        notetype={notetype}
        fields={fields}
        onFieldChange={(index, value) => {
          const next = [...(draft.current?.fields ?? fields)];
          next[index] = value;
          draft.current?.edit({ fields: next });
          setFields(next);
        }}
        tags={tags}
        onTagsChange={(next) => {
          draft.current?.edit({ tags: next });
          setTags(next);
        }}
        notices={[
          <FieldsCheckNotice
            key="check"
            state={check}
            notetypeId={notetype.id}
            firstField={fields[0] ?? ""}
            showEmpty
          />,
        ]}
        // For the draft of the Note these fields show, which may be left by the time a file is stored.
        arriving={loaded.draft.arriving}
        onAppend={(index, html) => loaded.draft.append(index, html)}
        onInputBlur={() => void draft.current?.flush()}
        composingRef={composing}
      />
    </div>
  );
}

function SaveStatus({ state }: { state: SaveState }) {
  if (state === "idle") return null;
  if (state === "error") {
    return (
      <Tooltip content={te("saveFailed")}>
        <span role="status" className="ms-auto flex shrink-0 items-center gap-1 text-danger">
          <CircleAlert aria-hidden className="size-3.5" />
          {te("notSaved")}
        </span>
      </Tooltip>
    );
  }
  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        "ms-auto flex shrink-0 items-center gap-1 text-ink-3 transition-opacity duration-[var(--dur)]",
        state === "saving" && "opacity-70",
      )}
    >
      {state === "saving" ? <Spinner className="size-3" /> : <Check aria-hidden className="size-3.5" />}
      {state === "saving" ? te("saving") : te("saved")}
    </span>
  );
}
