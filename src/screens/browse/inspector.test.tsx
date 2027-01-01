// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ getNote: vi.fn(), getNotetype: vi.fn(), cardsOfNote: vi.fn(), updateNotes: vi.fn() }));
vi.mock("@/lib/anki/generated/core", async (original) => ({ ...(await original<object>()), ...core }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), convertFileSrc: (path: string) => path }));

import { TooltipProvider } from "@/components/ui";
import { NoteSchema } from "@/lib/anki/proto/anki/notes_pb";
import { NotetypeSchema } from "@/lib/anki/proto/anki/notetypes_pb";
import { closeDrafts, reopenDrafts, saveDrafts } from "@/lib/note-draft";

import { CaretRequest, MULTI_INSPECTOR_GROUPS, NoteReader, RUN, type Shown } from "./inspector";
import { InspectorView, MultiSelectionPanel } from "./NoteInspector";
import type { ActionId } from "./keys";
import browseSource from "./Browse.tsx?raw";

const A = 1n;
const B = 2n;
const C = 3n;

/** The inspector, following a selection in a table of Cards. */
function inspector() {
  let row: bigint | null = null;
  let noteId: bigint | null | undefined = null;
  let shown: Shown | null = null;
  const views: string[] = [];
  const view = () => {
    const html = renderToString(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <InspectorView shown={shown} row={row} noteId={noteId} empty="EMPTY" />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    // A Note Type here is named after its Note.
    const note = /title="Note (\d+)"/.exec(html)?.[1];
    return html.includes("animate-spin") ? "spinner" : note ? (html.includes("inert") ? `${note} locked` : note) : html === "EMPTY" ? "empty" : "blank";
  };
  const reader = new NoteReader((next) => {
    shown = next;
    views.push(view());
  });
  const follow = (nextRow: bigint | null, nextNote: bigint | null | undefined) => {
    row = nextRow;
    noteId = nextNote;
    views.push(view());
    reader.follow(row, noteId);
  };
  return {
    /** Everything that was on screen since the last look, in order. */
    seen: () => views.splice(0).filter((each, i, all) => each !== all[i - 1]),
    edit: (front: string) => shown!.opened!.draft.edit({ fields: [front] }),
    draft: () => shown!.opened!.draft,
    /** A step to a row whose Note is known a little later. */
    async step(to: bigint, note = to) {
      follow(to, undefined);
      await vi.advanceTimersByTimeAsync(5);
      follow(to, note);
    },
    follow,
  };
}

const read = () => core.getNote.mock.calls.map(([{ nid }]) => nid);
const settle = () => vi.advanceTimersByTimeAsync(RUN);

beforeEach(() => {
  vi.useFakeTimers();
  for (const call of Object.values(core)) call.mockReset();
  core.getNote.mockImplementation(async ({ nid }) => create(NoteSchema, { id: nid, notetypeId: nid, fields: [`front ${nid}`] }));
  core.getNotetype.mockImplementation(async ({ ntid }) => create(NotetypeSchema, { id: ntid, name: `Note ${ntid}`, fields: [{ name: "Front" }] }));
  core.cardsOfNote.mockResolvedValue({ cids: [10n] });
  core.updateNotes.mockResolvedValue({});
});
afterEach(async () => {
  await closeDrafts("test");
  reopenDrafts();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("goes from one Note to the next with nothing in between", async () => {
  const { step, seen } = inspector();
  await step(A);
  await settle();
  expect(seen()).toEqual(["blank", "1"]);
  await step(B);
  await settle();
  expect(seen()).toEqual(["1 locked", "2"]);
});

it("takes edits only for the Note whose fields are shown", async () => {
  const { step, seen, edit } = inspector();
  await step(A);
  await settle();
  edit("typed in A");
  let answer!: () => void;
  core.getNote.mockImplementationOnce(({ nid }) => new Promise((resolve) => (answer = () => resolve(create(NoteSchema, { id: nid, notetypeId: nid, fields: ["front 2"] })))));
  await step(B);
  await vi.advanceTimersByTimeAsync(2000);
  // B is slow, so A is still in view. What was typed there before the step is saved there.
  expect(seen().at(-1)).toBe("1 locked");
  answer();
  await settle();
  expect(seen()).toEqual(["2"]);
  edit("typed in B");
  await vi.advanceTimersByTimeAsync(2000);
  expect(core.updateNotes.mock.calls.map(([{ notes }]) => [notes[0].id, notes[0].fields])).toEqual([
    [A, ["typed in A"]],
    [B, ["typed in B"]],
  ]);
});

it("reads a single step at once, and of a run only the row it starts with and the one it ends on", async () => {
  const { step, seen } = inspector();
  await step(A);
  await settle();
  seen();
  // A key held as long and repeated as often as a Mac does unless told otherwise.
  await step(B);
  await vi.advanceTimersByTimeAsync(1);
  expect(read()).toEqual([A, B]);
  await vi.advanceTimersByTimeAsync(494);
  for (let row = 10n; row < 40n; row++) {
    await step(row);
    await vi.advanceTimersByTimeAsync(78);
  }
  await settle();
  expect(read()).toEqual([A, B, 10n, 39n]);
  expect(seen()).toEqual(["1 locked", "2", "2 locked", "10", "10 locked", "39"]);
});

it("does not show a Note that arrives after another row was selected", async () => {
  const { step, seen } = inspector();
  await step(A);
  await settle();
  let late!: () => void;
  core.cardsOfNote.mockImplementationOnce(() => new Promise((resolve) => (late = () => resolve({ cids: [] }))));
  await step(B);
  await settle();
  await step(C);
  await settle();
  late();
  await settle();
  expect(seen().slice(-2)).toEqual(["1 locked", "3"]);
});

it("keeps the Note for another of its Cards, and for the row it came from", async () => {
  const { step, seen, follow } = inspector();
  await step(A);
  await settle();
  await step(11n, A);
  await settle();
  expect(seen()).toEqual(["blank", "1", "1 locked", "1"]);
  // Down and up again before the next one is shown.
  await step(12n, B);
  follow(11n, A);
  await settle();
  expect(seen()).toEqual(["1 locked", "1"]);
  expect(read().filter((id) => id === A)).toEqual([A]);
});

it("says that no Note is chosen, and starts afresh after that", async () => {
  const { step, seen, follow } = inspector();
  await step(A);
  await settle();
  follow(null, null);
  await step(B);
  await settle();
  expect(seen()).toEqual(["blank", "1", "empty", "blank", "2"]);
});

it("leaves it to the editor to say why a Note cannot be read", async () => {
  const { step, seen, follow } = inspector();
  await step(A);
  await settle();
  core.getNote.mockRejectedValueOnce(new Error("damaged"));
  await step(B);
  await settle();
  // The editor of B, which reads it again.
  expect(seen()).toEqual(["blank", "1", "1 locked", "blank"]);
  follow(null, null);
});

it("saves what is typed in a Note that was opened again while a picture for it was being stored", async () => {
  const { step, draft, edit } = inspector();
  await step(A);
  await settle();
  const editor = { onState: () => undefined, composing: () => false, onAppend: () => undefined };
  const first = draft();
  first.attach(editor);
  let stored!: () => void;
  first.arriving.track({
    stored: new Promise((resolve) => (stored = () => resolve({ files: ["paste.png"], failed: [] }))),
    spot: () => ({ index: 0, before: "", after: "" }),
    place: () => undefined,
  });
  await step(B);
  await settle();
  void first.leave();
  await step(A);
  await settle();
  expect(draft()).toBe(first);
  // The picture is there before the new editor is drawn.
  stored();
  await vi.advanceTimersByTimeAsync(0);
  draft().attach(editor);
  edit("typed in A");
  // The app closes before the edit saves on its own.
  await saveDrafts();
  expect(core.updateNotes.mock.lastCall?.[0].notes[0].fields).toEqual(["typed in A"]);
});

/** Where the caret goes when Enter asks for it. The inspector is hidden to begin with. */
function caret() {
  const [table, search, field, body] = ["table", "search", "field", "body"];
  const page = { activeElement: table, body };
  vi.stubGlobal("document", page);
  const row = {};
  let shown = false;
  const request = new CaretRequest(() => {
    if (shown) page.activeElement = field;
  });
  return {
    row,
    request,
    focus: (on: "table" | "search" | "body") => (page.activeElement = { table, search, body }[on]),
    /** The Note of the selected row comes into view, or goes. */
    note(ready: boolean, selection: object = row) {
      shown = ready;
      request.onReady(ready, selection);
    },
    at: () => page.activeElement,
  };
}

it("puts the caret in the Note at once, or as soon as it is there", () => {
  const { row, request, focus, note, at } = caret();
  request.ask(row);
  expect(at()).toBe("table");
  note(true);
  expect(at()).toBe("field");
  focus("table");
  request.ask(row);
  expect(at()).toBe("field");
  // Asked for from a field that was locked and is gone.
  note(false);
  request.ask(row);
  focus("body");
  note(true);
  expect(at()).toBe("field");
});

it.each(["table", "search"] as const)("leaves the caret in the %s when the inspector is hidden and shown after an Enter that was answered", (place) => {
  const { row, request, focus, note, at } = caret();
  note(true);
  request.ask(row);
  expect(at()).toBe("field");
  focus(place);
  note(false);
  note(true);
  expect(at()).toBe(place);
});

it("leaves the caret where the person went while the Note was loading", () => {
  const { row, request, focus, note, at } = caret();
  request.ask(row);
  focus("search");
  note(true);
  expect(at()).toBe("search");
  // Nor later, back in the table.
  focus("table");
  note(false);
  note(true);
  expect(at()).toBe("table");
});

it("forgets an Enter once another row is selected or the inspector is hidden", () => {
  const { row, request, note, at } = caret();
  request.ask(row);
  note(true, {});
  expect(at()).toBe("table");
  note(false);
  request.ask(row);
  request.drop();
  note(true);
  expect(at()).toBe("table");
});

it("lists every multi-selection inspector action from Browse's row menu and calls the same action id", () => {
  const menuGroupsMatch = /const groups: ActionId\[\]\[\] = \[([\s\S]*?)\n {2}\];/.exec(browseSource)!;
  const menuIds = new Set([...menuGroupsMatch[1].matchAll(/"(\w+)"/g)].map(([, id]) => id));
  const multiIds = MULTI_INSPECTOR_GROUPS.flat();
  expect(multiIds).toEqual([
    "toggleMark",
    "toggleSuspend",
    "toggleBury",
    "changeDeck",
    "changeNotetype",
    "setDue",
    "forget",
    "gradeNow",
    "reposition",
    "addTags",
    "removeTags",
    "findReplace",
    "exportNotes",
    "delete",
  ]);
  for (const id of multiIds) {
    expect(menuIds.has(id), `${id} must exist in the row menu`).toBe(true);
  }

  const called: ActionId[] = [];
  const flags = ([1, 2, 3, 4, 5, 6, 7] as const).map((n) => ({
    id: `flag${n}` as ActionId,
    n,
    label: `Flag ${n}`,
    shortcut: `Ctrl+${n}`,
    checked: n === 2,
  }));
  const groups = MULTI_INSPECTOR_GROUPS.map((group) =>
    group.map((id) => ({
      id,
      label: id,
      icon: null,
      shortcut: id === "delete" ? "Ctrl+Del" : undefined,
      danger: id === "delete",
    })),
  );

  const sideHtml = renderToString(
    <TooltipProvider>
      <MultiSelectionPanel title="4 Cards selected" flags={flags} groups={groups} below={false} onAction={(id) => called.push(id)} />
    </TooltipProvider>,
  );
  expect(sideHtml).toContain("4 Cards selected");
  expect(sideHtml).toContain("bg-surface-2");
  for (const f of flags) expect(sideHtml).toContain(`data-action="${f.id}"`);
  for (const id of multiIds) expect(sideHtml).toContain(`data-action="${id}"`);
  expect(sideHtml).toContain("text-danger");

  const belowHtml = renderToString(
    <TooltipProvider>
      <MultiSelectionPanel title="4 Cards selected" flags={flags} groups={groups} below onAction={(id) => called.push(id)} />
    </TooltipProvider>,
  );
  expect(belowHtml).toContain("grid-cols-[repeat(auto-fit,minmax(176px,1fr))]");
  expect(belowHtml).toContain("@max-[415px]:border-t");
  expect(sideHtml).toContain("-ms-1.5");

  // Invoke every action button's onClick directly from the element tree to prove each calls its exact ActionId.
  const collect = (node: unknown): { "data-action"?: ActionId; onClick?: () => void }[] => {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap(collect);
    const el = node as { props?: Record<string, unknown> };
    const own = el.props?.["data-action"] ? [el.props as { "data-action"?: ActionId; onClick?: () => void }] : [];
    return [...own, ...collect(el.props?.children)];
  };
  const buttons = collect(MultiSelectionPanel({ title: "4 Cards selected", flags, groups, below: false, onAction: (id) => called.push(id) }));
  for (const button of buttons) button.onClick?.();
  expect(called).toEqual([...flags.map((f) => f.id), ...multiIds]);
});
