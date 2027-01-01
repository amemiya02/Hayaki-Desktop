// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Anki's Add window (DESIGN.md › Layout): the Note Type and Deck
 * pop-ups, History and Add in the toolbar; the fields and Tags below. Sticky
 * fields keep their content for the next Note. After each Add the footer
 * names the Deck and offers Undo. A side panel shows a live Card preview or
 * the history of added Notes.
 */
import { useQuery } from "@tanstack/react-query";
import { Eye, FileCog, History, ImagePlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { CardPreview, type PreviewSide } from "@/components/editor/CardPreview";
import { Chooser } from "@/components/editor/Chooser";
import { checkMessage, CheckState, FieldsCheckNotice, useFieldsCheck } from "@/components/editor/FieldsCheck";
import { FieldsEditor, type FieldsEditorHandle } from "@/components/editor/FieldsEditor";
import { isImageOcclusion } from "@/components/editor/markup";
import { htmlToText } from "@/components/editor/sanitize";
import { EmptyState } from "@/components/empty-state";
import { PathText } from "@/components/path-text";
import { ToolbarButton } from "@/components/toolbar";
import { Button, cn, Dialog, Segmented, Spinner } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { Note } from "@/lib/anki/proto/anki/notes_pb";
import type { Notetype } from "@/lib/anki/proto/anki/notetypes_pb";
import { isMacPlatform } from "@/lib/chord";
import { errorMessage, isComposing } from "@/lib/dom";
import { handledByPage } from "@/lib/handled-keys";
import { firstLanguage, localeCompare, t, tr } from "@/lib/i18n";
import { Arrivals } from "@/lib/note-draft";
import { te } from "@/lib/strings/editor";
import { ts } from "@/lib/strings/shell";
import { startImageOcclusion } from "@/screens/image-occlusion/start";
import { onCollectionReset, sendToMain } from "@/shell/window-bridge";

import { addFieldMinHeight, AddStep, fieldsAfterAdd, fieldsEditedSince, type AddForm, type AddOutcome, type Pressed } from "./add-step";
import { entryTime, useAddHistory } from "./history";
import { onNotetypeChange, ORIGIN, pinField, readNotetype } from "./notetype";
import { takeAddRequests, useAddRequests, type AddPrefill, type AddRequest } from "./prefill";
import { ToolbarSpace, WindowToolbar } from "./toolbar";

/** How long the "Added to …" line stays (DESIGN.md › Layout). */
const STATUS_MS = 4000;

/* ------------------------------ Panel preference ------------------------------ */

type PanelTab = "history" | "preview";
const PANEL_KEY = "hayaki.add.panel";

function loadPanel(): { open: boolean; tab: PanelTab } {
  try {
    const saved = JSON.parse(localStorage.getItem(PANEL_KEY) ?? "null") as { open?: boolean; tab?: PanelTab } | null;
    // Closed until asked for: the window opens at 720 px, where the panel would cover the fields.
    return { open: saved?.open ?? false, tab: saved?.tab === "history" ? "history" : "preview" };
  } catch {
    return { open: false, tab: "preview" };
  }
}

function savePanel(value: { open: boolean; tab: PanelTab }) {
  try {
    localStorage.setItem(PANEL_KEY, JSON.stringify(value));
  } catch {
    // A convenience only.
  }
}

/** Shows the tab, or closes the panel when that tab is already showing. */
function togglePanelTab(panel: { open: boolean; tab: PanelTab }, tab: PanelTab): { open: boolean; tab: PanelTab } {
  return panel.open && panel.tab === tab ? { open: false, tab } : { open: true, tab };
}

/* ------------------------------ Screen ------------------------------ */

/** Anki shows History on ⌘⇧H on macOS, where ⌘H hides the app, and Ctrl+H elsewhere. */
const HISTORY_CHORD = isMacPlatform() ? "Ctrl+Shift+H" : "Ctrl+H";

function hasContent(fields: string[], sticky: boolean[]): boolean {
  return fields.some((f, i) => !sticky[i] && htmlToText(f) !== "") || fields.some((f, i) => !sticky[i] && /<img|\[sound:/i.test(f));
}

/** The last Add, for the status line under the toolbar. */
interface Added {
  deck: string;
  noteId: bigint;
  /** The collection's undo step right after the Add; Undo checks nothing came since. */
  step: number | null;
  /** Set once Undo has taken the Note back. */
  undone: string | null;
}

export interface AddScreenProps {
  /** False while Image Occlusion covers the screen: the screen's keys stand down. */
  active?: boolean;
  /** Called once, when the first Note is ready to type into (or the screen could not start). */
  onReady?: () => void;
  /** Whether the fields hold typed or prefilled text that closing would lose. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Escape: the window closes (asking first when there is text). */
  onClose?: () => void;
}

export function AddScreen({ active = true, onReady, onDirtyChange, onClose }: AddScreenProps) {
  const notetypes = useQuery({
    queryKey: ["editor", "notetypeNames"],
    queryFn: async () => (await core.getNotetypeNames()).entries.map((e) => ({ id: e.id, name: e.name })),
  });
  const decks = useQuery({
    queryKey: ["editor", "deckNames"],
    queryFn: async () =>
      (await core.getDeckNames({ skipEmptyDefault: true, includeFiltered: false })).entries
        .map((e) => ({ id: e.id, name: e.name }))
        .sort((a, b) => localeCompare(a.name, b.name)),
  });

  const [notetypeId, setNotetypeId] = useState<bigint | null>(null);
  /** Bumped to load a fresh Note of the same type (a prefill for the type already shown). */
  const [reload, setReload] = useState(0);
  const [deckId, setDeckId] = useState<bigint | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  // The list leaves out an empty Default Deck, but the defaults can still name it (Anki adds
  // to it all the same); the pop-up then shows its name rather than nothing.
  const unlisted = deckId !== null && decks.data !== undefined && !decks.data.some((d) => d.id === deckId);
  const unlistedDeck = useQuery({
    queryKey: ["editor", "deckName", String(deckId)],
    queryFn: async () => ({ id: deckId!, name: (await core.getDeck({ did: deckId! })).name }),
    enabled: unlisted,
  });
  const deckItems = unlisted && unlistedDeck.data ? [unlistedDeck.data, ...(decks.data ?? [])] : (decks.data ?? []);

  // The history carries over from earlier sessions; Notes deleted since drop out of it.
  useEffect(() => {
    const history = useAddHistory.getState();
    history.load();
    void history.prune();
  }, []);
  const [notetype, setNotetype] = useState<Notetype | null>(null);
  const [template, setTemplate] = useState<Note | null>(null);
  const [fields, setFields] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [sticky, setSticky] = useState<boolean[]>([]);
  const [adding, setAdding] = useState(false);
  const [triedAdd, setTriedAdd] = useState(false);
  /** Set while Anki's question about a missing cloze deletion is open; takes the answer. */
  const [askingCloze, setAskingCloze] = useState<((add: boolean) => void) | null>(null);
  const [chooser, setChooser] = useState<"notetype" | "deck" | null>(null);
  const [panel, setPanelState] = useState(loadPanel);
  const [wide, setWide] = useState(true);
  const [windowHeight, setWindowHeight] = useState(() => (typeof window !== "undefined" ? window.innerHeight : 640));
  const [side, setSide] = useState<PreviewSide>("question");
  const [added, setAdded] = useState<Added | null>(null);
  const [holdStatus, setHoldStatus] = useState(false);

  const editor = useRef<FieldsEditorHandle>(null);
  const container = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const latest = useRef({ fields, tags, sticky, notetype, template, deckId });
  const prefill = useRef<AddPrefill | null>(null);
  /** The Note Type asked for last, ahead of the render that shows it. */
  const selected = useRef<bigint | null>(null);
  latest.current = { ...latest.current, sticky, notetype, template, deckId };

  const setPanel = useCallback((next: { open: boolean; tab: PanelTab } | ((p: { open: boolean; tab: PanelTab }) => { open: boolean; tab: PanelTab })) => {
    setPanelState((p) => {
      const value = typeof next === "function" ? next(p) : next;
      savePanel(value);
      return value;
    });
  }, []);

  const selectNotetype = useCallback((id: bigint) => {
    selected.current = id;
    setNotetypeId(id);
  }, []);

  const chooseNotetype = useCallback(
    async (id: bigint) => {
      if (id === selected.current) return;
      selectNotetype(id);
      try {
        const deck = await core.defaultDeckForNotetype({ ntid: id });
        if (deck.did) setDeckId(deck.did);
      } catch {
        // Keep the current Deck.
      }
    },
    [selectNotetype],
  );

  /** A Note to start from replaces what is typed (Anki's set_note); a preset picks the Note Type, then the Deck. */
  const applyRequest = useCallback(
    async (request: AddRequest) => {
      if (request.kind === "prefill") {
        const copy = request.prefill;
        prefill.current = copy;
        setDeckId(copy.deckId);
        if (selected.current === copy.notetypeId) setReload((n) => n + 1);
        else selectNotetype(copy.notetypeId);
        return;
      }
      const { notetypeId: type, deckId: deck } = request.preset;
      if (type !== undefined) await chooseNotetype(type);
      if (deck !== undefined) setDeckId(deck);
    },
    [chooseNotetype, selectNotetype],
  );

  // The Deck and Note Type Anki would choose, then what the other windows asked
  // for, in order; later requests follow as they arrive.
  const chain = useRef<Promise<void>>(Promise.resolve());
  const initial = useRef<AddRequest[] | null>(null);
  useEffect(() => {
    let live = true;
    const enqueue = (task: () => Promise<void>) => {
      chain.current = chain.current.then(task).catch((err: unknown) => {
        toast.error(errorMessage(err));
      });
    };
    // (Strict Mode runs this twice; the second run reuses what the first took.)
    initial.current ??= takeAddRequests();
    const requests = initial.current;
    enqueue(async () => {
      if (!live) return;
      if (!requests.some((r) => r.kind === "prefill")) {
        try {
          const d = await core.defaultsForAdding({ homeDeckOfCurrentReviewCard: 0n });
          if (!live) return;
          setDeckId(d.deckId);
          selectNotetype(d.notetypeId);
        } catch (err) {
          if (live) setStartError(errorMessage(err));
          return;
        }
      }
      for (const request of requests) {
        if (!live) return;
        await applyRequest(request);
      }
    });
    const stop = useAddRequests.subscribe((s) => {
      if (!s.queue.length) return;
      for (const request of takeAddRequests()) enqueue(() => applyRequest(request));
    });
    return () => {
      live = false;
      stop();
    };
  }, [applyRequest, selectNotetype]);

  // A Note Type or Deck picked before that the collection lacks now is chosen again as Anki would
  // by default; a Note Type that is still there is read afresh. What was typed carries over by
  // field name, as when switching Note Type.
  const followCollection = useCallback(() => {
    chain.current = chain.current
      .then(async () => {
        const [types, deckList] = await Promise.all([
          core.getNotetypeNames(),
          core.getDeckNames({ skipEmptyDefault: false, includeFiltered: false }),
        ]);
        const type = selected.current;
        const deck = latest.current.deckId;
        const typeKept = type !== null && types.entries.some((e) => e.id === type);
        const deckKept = deck !== null && deckList.entries.some((e) => e.id === deck);
        if (!typeKept || !deckKept) {
          const d = await core.defaultsForAdding({ homeDeckOfCurrentReviewCard: 0n });
          if (!deckKept) setDeckId(d.deckId);
          if (!typeKept) selectNotetype(d.notetypeId);
        }
        if (typeKept) setReload((n) => n + 1);
      })
      .catch((err: unknown) => {
        toast.error(errorMessage(err));
      });
  }, [selectNotetype]);

  // Another window edited the Note Type: a Note with the old number of fields could not be added.
  useEffect(() => onNotetypeChange(followCollection), [followCollection]);

  // Another window replaced the collection (a full sync, a .colpkg import, a restore) while text
  // kept this window open.
  useEffect(
    () =>
      onCollectionReset(() => {
        setAdded(null);
        void useAddHistory.getState().prune();
        followCollection();
      }),
    [followCollection],
  );

  // A new Note of the chosen type, carrying over what was already typed.
  useEffect(() => {
    if (notetypeId === null) return;
    let live = true;
    readNotetype(notetypeId, () => latest.current)
      .then(({ notetype: nt, template: note, fields: carried }) => {
        if (!live) return;
        let next = carried;
        const copy = prefill.current;
        if (copy && copy.notetypeId === nt.id) {
          prefill.current = null;
          next = copy.fields.slice(0, nt.fields.length);
          while (next.length < nt.fields.length) next.push("");
          latest.current.tags = copy.tags;
          setTags(copy.tags);
        }
        latest.current.fields = next;
        setNotetype(nt);
        setTemplate(note);
        setFields(next);
        setSticky(nt.fields.map((f) => !!f.config?.sticky));
        setTriedAdd(false);
      })
      .catch((err: unknown) => {
        if (!live) return;
        // Read again, not first shown: what is typed stays on screen.
        if (latest.current.notetype?.id === notetypeId) toast.error(errorMessage(err));
        else setStartError(errorMessage(err));
      });
    return () => {
      live = false;
    };
  }, [notetypeId, reload]);

  // The side panel floats over the fields when the window is narrow, and field heights adapt to window height.
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setWide(entry.contentRect.width >= 700);
      setWindowHeight(window.innerHeight);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The window shows once there is something to type into.
  const ready = !!startError || (!!notetype && !!template);
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  const told = useRef(false);
  useEffect(() => {
    if (!ready || told.current) return;
    told.current = true;
    readyRef.current?.();
  }, [ready]);

  // Typed or prefilled content asks before the window closes; Add empties it. A Note being added
  // exists only here until the collection has it, whatever the fields hold by now.
  const dirty = adding || hasContent(fields, sticky);
  const dirtyRef = useRef(onDirtyChange);
  dirtyRef.current = onDirtyChange;
  useEffect(() => dirtyRef.current?.(dirty), [dirty]);

  // "Added to {Deck} · Undo" for four seconds; held while the pointer or focus is on it.
  useEffect(() => {
    if (!added || holdStatus) return;
    const timer = setTimeout(() => setAdded(null), STATUS_MS);
    return () => clearTimeout(timer);
  }, [added, holdStatus]);

  const check = useFieldsCheck(0n, notetype?.id, fields);

  const resetAfterAdd = ({ note: { fields: pressed } }: Pressed) => {
    const { template: base, sticky: pinned, fields: current } = latest.current;
    // Text an input method has not finished is not in `current` yet; emptying its field would lose it.
    const composingIn = composing.current ? document.activeElement?.closest<HTMLElement>("[data-field-index]")?.dataset.fieldIndex : undefined;
    const keep = pinned.map((pin, i) => pin || String(i) === composingIn);
    const next = fieldsAfterAdd(current, pressed, keep, base?.fields ?? []);
    const typing = composing.current || current.some((value, i) => value !== pressed[i]);
    latest.current.fields = next;
    setFields(next);
    setTriedAdd(false);
    // Whoever has begun the next Note keeps the caret.
    if (!typing) editor.current?.focusField(0);
  };

  const onOutcome = async (outcome: AddOutcome) => {
    switch (outcome.kind) {
      case "filesFailed":
        toast.error(te("addFailed"), { description: outcome.names.map((name) => te("attachFailed", { name })).join("\n") });
        return;
      case "refused":
        if (outcome.state === CheckState.EMPTY) {
          setTriedAdd(true);
          editor.current?.focusField(0);
        } else {
          toast.error(checkMessage(outcome.state));
        }
        return;
      case "declined":
        return;
      case "failed": {
        const base = errorMessage(outcome.error);
        const description = fieldsEditedSince(latest.current.fields, outcome.pressed.note.fields)
          ? `${base}\n${te("addFailedEdited")}`
          : base;
        toast.error(te("addFailed"), { description });
        return;
      }
      case "added": {
        const { pressed, note, noteId } = outcome;
        resetAfterAdd(pressed);
        const deck = deckItems.find((d) => d.id === pressed.deckId)?.name ?? "";
        useAddHistory.getState().push({
          id: noteId,
          text: htmlToText(note.fields[0] ?? "") || htmlToText(note.fields.join(" ")),
          notetype: notetypes.data?.find((n) => n.id === note.notetypeId)?.name ?? "",
          deck,
          addedAt: Date.now(),
        });
        let step: number | null = null;
        try {
          step = (await core.getUndoStatus()).lastStep;
        } catch {
          // Undo then takes back the last step without checking it.
        }
        setAdded({ deck, noteId, step, undone: null });
      }
    }
  };

  const [arriving] = useState(() => new Arrivals());
  const form = useRef<AddForm | null>(null);
  form.current = {
    arriving,
    press: () => {
      const { template: base, notetype: nt, deckId: deck } = latest.current;
      if (!base || !nt || deck === null || isImageOcclusion(nt) || composing.current) return null;
      const committedTags = editor.current?.commitTags() ?? latest.current.tags;
      return { note: { ...base, fields: [...latest.current.fields], tags: [...committedTags] }, deckId: deck };
    },
    pinned: (index) => !!latest.current.sticky[index],
    addWithoutCloze: async () => {
      const inTags = document.activeElement instanceof HTMLInputElement;
      const add = await new Promise<boolean>((answer) => setAskingCloze(() => answer));
      // The dialog gives the focus back to what had it, which will do for the tags. But a click on Add
      // took it from the field, and WebKit has dropped the field's selection.
      if (!add && !inTags) editor.current?.refocus();
      return add;
    },
    onRunning: setAdding,
    onOutcome,
  };
  const [adder] = useState(() => new AddStep(() => form.current!));
  const answerCloze = (add: boolean) => {
    // Closed first: the dialog holds the focus until then.
    setAskingCloze(null);
    askingCloze?.(add);
  };

  const undoAdd = useCallback(async () => {
    const last = added;
    if (!last || last.undone) return;
    try {
      // Another window may have changed the collection since; Undo would take that back instead.
      if (last.step !== null && (await core.getUndoStatus()).lastStep !== last.step) {
        setAdded(null);
        return;
      }
      const out = await core.undo({ origin: ORIGIN });
      useAddHistory.getState().remove(last.noteId);
      // The line says what Undo did, then goes; the caret returns to the fields.
      setAdded({ ...last, undone: tr("undo-action-undone", { action: out.operation }) });
      setHoldStatus(false);
      editor.current?.focusField(0);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }, [added]);

  // Anki's Add shortcuts. They stand down while Image Occlusion covers the screen.
  const narrowPanel = panel.open && !wide;
  useEffect(() => {
    if (!active) return;
    const listener = (e: KeyboardEvent) => {
      if (isComposing(e)) return;
      const mod = e.ctrlKey || e.metaKey;
      const overlay = document.querySelector("[role=dialog], [role=menu], [role=listbox]");
      if (mod && e.key === "Enter") {
        if (overlay && !overlay.closest("[data-tag-suggestions]")) return;
        e.preventDefault();
        void adder.add();
        return;
      }
      // The Note Type and Deck lists are popovers (`data-side`): one may give way to the other.
      if (document.querySelector("[role=dialog]:not([data-side])")) return;
      if (mod && !e.shiftKey && !e.altKey && e.code === "KeyN") {
        e.preventDefault();
        setChooser("notetype");
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && e.code === "KeyD") {
        e.preventDefault();
        setChooser("deck");
        return;
      }
      if (mod && e.shiftKey && e.code === "KeyP") {
        e.preventDefault();
        setPanel((p) => togglePanelTab(p, "preview"));
        return;
      }
      if (mod && !e.altKey && e.code === "KeyH") {
        e.preventDefault();
        setPanel((p) => togglePanelTab(p, "history"));
        return;
      }
      if (e.key === "Escape" && !mod && !overlay && !handledByPage(e)) {
        e.preventDefault();
        // A panel floating over the fields goes first.
        if (narrowPanel) setPanel((p) => ({ ...p, open: false }));
        else onClose?.();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [active, adder, onClose, narrowPanel, setPanel]);

  // Back from Image Occlusion: the caret returns to the first field.
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) editor.current?.focusField(0);
    wasActive.current = active;
  }, [active]);

  const toggleSticky = async (index: number) => {
    const nt = latest.current.notetype;
    if (!nt) return;
    const value = !sticky[index];
    setSticky((prev) => prev.map((v, i) => (i === index ? value : v)));
    try {
      // Anki keeps the pin on the Note Type, so it lasts between sessions.
      await pinField(nt, index, value);
    } catch {
      setSticky((prev) => prev.map((v, i) => (i === index ? !value : v)));
    }
  };

  const notices = useMemo(
    () =>
      notetype
        ? [
            <FieldsCheckNotice
              key="check"
              state={triedAdd ? CheckState.EMPTY : check}
              notetypeId={notetype.id}
              firstField={fields[0] ?? ""}
              showEmpty={triedAdd}
            />,
          ]
        : [],
    [check, notetype, fields, triedAdd],
  );

  const io = isImageOcclusion(notetype);
  const notetypeActions = [
    {
      id: "image-occlusion",
      label: `${tr("notetypes-image-occlusion-name")}…`,
      icon: <ImagePlus />,
      run: () => void startImageOcclusion(),
    },
    {
      id: "manage",
      label: `${tr("qt-misc-manage-note-types")}…`,
      icon: <FileCog />,
      run: () => void sendToMain({ kind: "navigate", route: { name: "notetypes" } }),
    },
  ];

  let content;
  if (startError) {
    content = (
      <div className="grid flex-1 place-items-center px-8">
        <div className="max-w-[420px] text-center">
          <p className="text-body font-medium text-ink">{t("error.title")}</p>
          <p className="selectable mt-1.5 text-control text-ink-2">{startError}</p>
        </div>
      </div>
    );
  } else if (notetype && io) {
    // An Image Occlusion Note is drawn on its image, not typed into fields.
    content = (
      <div className="grid flex-1 place-items-center px-8">
        <div className="flex max-w-[400px] flex-col items-center text-center">
          <ImagePlus aria-hidden className="mb-4 size-6 text-ink-3" />
          <h2 className="text-title font-semibold text-ink">{tr("notetypes-image-occlusion-name")}</h2>
          <p className="mt-2 text-body text-ink-2">{ts("imageOcclusionLead")}</p>
          <Button className="mt-6" autoFocus onClick={() => void startImageOcclusion(notetype.id)}>
            <ImagePlus />
            {ts("openImageOcclusion")}
          </Button>
        </div>
      </div>
    );
  } else if (notetype && template) {
    content = (
      <FieldsEditor
        ref={editor}
        // The footer's place, kept at the end of the fields.
        className="flex-1 scroll-pb-8 pb-8"
        mode="add"
        notetype={notetype}
        fields={fields}
        invalidFields={triedAdd ? [0] : undefined}
        fieldMinHeight={(index, count) => addFieldMinHeight(index, count, windowHeight)}
        onFieldKey={(index) => {
          if (index === 0 && triedAdd) setTriedAdd(false);
        }}
        onFieldChange={(index, value) => {
          if (index === 0 && triedAdd) setTriedAdd(false);
          const next = [...latest.current.fields];
          next[index] = value;
          latest.current.fields = next;
          setFields(next);
          arriving.acknowledge();
        }}
        tags={tags}
        onTagsChange={(next) => {
          latest.current.tags = next;
          setTags(next);
        }}
        sticky={sticky}
        onToggleSticky={(index) => void toggleSticky(index)}
        notices={notices}
        arriving={arriving}
        composingRef={composing}
        autoFocus
      />
    );
  } else {
    content = (
      <div className="grid flex-1 place-items-center">
        <Spinner className="size-5" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg">
      <WindowToolbar>
        <Chooser
          trigger="toolbar"
          label={tr("notetypes-notetype")}
          shortcut="Ctrl+N"
          items={notetypes.data ?? []}
          value={notetypeId}
          onSelect={(id) => void chooseNotetype(id)}
          open={chooser === "notetype"}
          onOpenChange={(open) => setChooser(open ? "notetype" : null)}
          searchLabel={te("searchNotetypes")}
          actions={notetypeActions}
          className="max-w-[220px]"
        />
        <Chooser
          trigger="toolbar"
          label={tr("decks-deck")}
          shortcut="Ctrl+D"
          items={deckItems}
          value={deckId}
          onSelect={setDeckId}
          open={chooser === "deck"}
          onOpenChange={(open) => setChooser(open ? "deck" : null)}
          searchLabel={te("searchDecks")}
          hierarchical
          className="max-w-[280px]"
        />
        <ToolbarSpace />
        <ToolbarButton
          iconOnly
          label={tr("actions-preview")}
          keys="Ctrl+Shift+P"
          aria-pressed={panel.open && panel.tab === "preview"}
          onClick={() => setPanel((p) => togglePanelTab(p, "preview"))}
        >
          <Eye />
        </ToolbarButton>
        <ToolbarButton
          iconOnly
          label={tr("adding-history")}
          keys={HISTORY_CHORD}
          aria-pressed={panel.open && panel.tab === "history"}
          onClick={() => setPanel((p) => togglePanelTab(p, "history"))}
        >
          <History />
        </ToolbarButton>
        <ToolbarButton
          prominent
          keys="Ctrl+Enter"
          className="ms-1.5"
          // Busy rather than disabled: a disabled button would drop the focus.
          disabled={!template || io}
          busy={adding}
          onClick={() => void adder.add()}
        >
          {tr("actions-add")}
        </ToolbarButton>
      </WindowToolbar>

      <div ref={container} className="relative flex min-h-0 flex-1">
        <div className="relative flex min-w-0 flex-1 flex-col">
          {content}
          <StatusLine added={added} onUndo={() => void undoAdd()} onHold={setHoldStatus} className={cn(narrowPanel && "pe-[308px]")} />
        </div>

        {panel.open && (
          <aside
            aria-label={panel.tab === "history" ? tr("adding-history") : tr("actions-preview")}
            className={cn(
              "flex w-[300px] shrink-0 flex-col border-s border-line bg-bg",
              !wide && "absolute inset-y-0 end-0 z-30 shadow-pop",
            )}
          >
            <div className="flex h-10 shrink-0 items-center border-b border-line px-5">
              {panel.tab === "preview" ? (
                <Segmented
                  label={tr("actions-preview")}
                  size="sm"
                  stretch
                  value={side}
                  onChange={setSide}
                  options={[
                    { value: "question", label: te("question") },
                    { value: "answer", label: te("answer") },
                  ]}
                />
              ) : (
                <h2 className="text-control font-semibold text-ink">{tr("adding-history")}</h2>
              )}
            </div>
            <div className="min-h-0 flex-1">
              {panel.tab === "preview" ? (
                notetype ? (
                  <CardPreview notetype={notetype} fields={fields} tags={tags} side={side} />
                ) : null
              ) : (
                <HistoryList onOpen={(id) => void sendToMain({ kind: "navigate", route: { name: "browse", search: `nid:${id}` } })} />
              )}
            </div>
          </aside>
        )}
      </div>

      <Dialog
        open={askingCloze !== null}
        onOpenChange={(open) => !open && answerCloze(false)}
        title={tr("actions-add-note")}
        description={tr("adding-you-have-a-cloze-deletion-note")}
        footer={
          <>
            <Button onClick={() => answerCloze(false)}>{tr("adding-keep-editing")}</Button>
            <Button variant="primary" autoFocus onClick={() => answerCloze(true)}>
              {tr("actions-add")}
            </Button>
          </>
        }
      />
    </div>
  );
}

/**
 * The window's 32 px footer: "Added to {Deck} · Undo" after an Add, or what Undo
 * did. It has its own place, so the fields never move, and shows nothing the rest
 * of the time. The live region stays in place so screen readers hear it.
 */
function StatusLine({
  added,
  onUndo,
  onHold,
  className,
}: {
  added: Added | null;
  onUndo: () => void;
  onHold: (hold: boolean) => void;
  className?: string;
}) {
  // The last words stay while they fade out.
  const [line, setLine] = useState(added);
  if (added && added !== line) setLine(added);
  return (
    <div role="status">
      <div
        onPointerEnter={() => onHold(true)}
        onPointerLeave={() => onHold(false)}
        onFocus={() => onHold(true)}
        onBlur={() => onHold(false)}
        className={cn(
          "absolute inset-x-0 bottom-0 z-10 flex h-8 items-center gap-1.5 border-t border-line bg-bg ps-5 pe-3 text-caption text-ink-2",
          "transition-[opacity,visibility] duration-[var(--dur-fast)]",
          !added && "invisible opacity-0",
          className,
        )}
      >
        {line?.undone ? (
          <span className="truncate">{line.undone}</span>
        ) : (
          line && (
            <>
              {/* A new element for each Note: the same words are said again. */}
              <span key={line.noteId} className="min-w-0 truncate">
                {line.deck ? te("addedTo", { deck: line.deck }) : tr("adding-added")}
              </span>
              <span aria-hidden className="text-ink-3">
                ·
              </span>
              <button
                type="button"
                onClick={onUndo}
                className="-ms-1 h-6 shrink-0 rounded-[6px] px-1.5 font-medium text-ink hover:bg-selected-idle"
              >
                {tr("undo-undo")}
              </button>
            </>
          )
        )}
      </div>
    </div>
  );
}

function formatHistoryTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat(firstLanguage(), { hour: "2-digit", minute: "2-digit" }).format(new Date(ts));
  } catch {
    return "";
  }
}

function HistoryList({ onOpen }: { onOpen: (id: bigint) => void }) {
  const entries = useAddHistory((s) => s.entries);
  if (!entries.length) {
    return <EmptyState small title={te("historyEmpty")} />;
  }
  return (
    <ul className="h-full overflow-auto px-5 py-2">
      {entries.map((entry) => {
        const ts = entryTime(entry);
        const time = ts !== null ? formatHistoryTime(ts) : "";
        return (
          <li key={String(entry.id)}>
            <button
              type="button"
              onClick={() => onOpen(entry.id)}
              className="-mx-2.5 flex min-h-8 w-[calc(100%+20px)] flex-col justify-center gap-0.5 rounded-[8px] px-2.5 py-1.5 text-start transition-colors duration-[var(--dur-fast)] hover:bg-hover active:bg-press active:duration-0"
            >
              <span className="flex w-full items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate text-control text-ink">{entry.text || te("emptyField")}</span>
                {time && <span className="tabular shrink-0 text-caption text-ink-3">{time}</span>}
              </span>
              {(entry.notetype || entry.deck) && (
                <span className="flex w-full items-center gap-1 text-caption text-ink-3">
                  {entry.notetype && <span className="shrink-0 truncate">{entry.notetype}</span>}
                  {entry.notetype && entry.deck && <span aria-hidden>·</span>}
                  {entry.deck && <PathText name={entry.deck} className="min-w-0 flex-1" />}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
