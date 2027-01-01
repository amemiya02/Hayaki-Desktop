// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create, toBinary } from "@bufbuild/protobuf";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StateCreator } from "zustand";

const { core, invoke, toast, pressed } = vi.hoisted(() => ({
  core: { checkDatabase: vi.fn(), checkMedia: vi.fn(), getEmptyCards: vi.fn(), updateNotes: vi.fn() },
  invoke: vi.fn(),
  toast: { error: vi.fn() },
  /** What each button on screen does, by its text. */
  pressed: new Map<string, () => void>(),
}));
vi.mock("@/lib/anki/generated/core", () => core);
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => false }));
vi.mock("sonner", () => ({ toast }));
// Drawn on a server, a store is what it was at first. Here it is what it is now.
vi.mock("zustand", async (original) => {
  const zustand = await original<typeof import("zustand")>();
  const bind = (initial: StateCreator<object>) => {
    const store = zustand.createStore(initial);
    store.getInitialState = store.getState;
    return Object.assign((select: (state: object) => unknown) => zustand.useStore(store, select), store);
  };
  return { ...zustand, create: (initial?: StateCreator<object>) => (initial ? bind(initial) : bind) };
});
// A dialog is drawn through a portal, which needs a document. What is in it is what counts here.
vi.mock("@/components/ui", async (original) => ({
  ...(await original<object>()),
  Dialog: ({ title, children, footer }: Record<string, ReactNode>) => (
    <section title={String(title)}>
      <main>{children}</main>
      <footer>{footer}</footer>
    </section>
  ),
  Button: ({ children, onClick, "aria-busy": busy }: { children: string; onClick: () => void; "aria-busy"?: boolean }) => {
    pressed.set(children, onClick);
    return <button aria-busy={busy}>{children}</button>;
  },
}));

import { BackendError_Kind, BackendErrorSchema } from "@/lib/anki/proto/anki/backend_pb";
import { OpChangesWithCountSchema } from "@/lib/anki/proto/anki/collection_pb";
import { NoteSchema } from "@/lib/anki/proto/anki/notes_pb";
import { CoreError, onCollectionChange } from "@/lib/anki/transport";
import { discardUnsaved, openDraft } from "@/lib/note-draft";
import { resetQueries } from "@/lib/queries";

import { checkDatabase, checkMedia, emptyCards, ToolsHost } from "./Tools";

const GIVE = "Give Them Their Own IDs";

/** What the dialog shows: its text, and its buttons in their order. */
function dialog() {
  pressed.clear();
  const html = renderToStaticMarkup(<ToolsHost />);
  return {
    html,
    text: html.replace(/<footer>.*<\/footer>/s, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    buttons: [...pressed.keys()],
  };
}
const press = async (button: string) => {
  dialog();
  pressed.get(button)!();
  await settled();
};
const settled = () => new Promise((resolve) => setTimeout(resolve));
const repairs = () => invoke.mock.calls.filter(([command]) => command === "shared_guids_repair");

/** What the shell answers: how many Notes share a GUID, and what its repair comes to. */
let shared: () => Promise<number>;
let repair: () => Promise<ArrayBuffer>;
const repaired = (count: number) => toBinary(OpChangesWithCountSchema, create(OpChangesWithCountSchema, { count, changes: { note: true } })).slice().buffer;

beforeEach(async () => {
  shared = async () => 3;
  repair = async () => repaired(2);
  core.checkDatabase.mockReset().mockResolvedValue({ problems: [] });
  core.updateNotes.mockReset().mockResolvedValue({});
  toast.error.mockReset();
  invoke.mockReset().mockImplementation((command: string) => (command === "shared_guids_count" ? shared() : repair()));
});

describe("Check Database", () => {
  it("says nothing of GUIDs when no Notes share one", async () => {
    shared = async () => 0;
    await checkDatabase();
    const { text, buttons } = dialog();
    expect(text).toBe("database-check-rebuilt");
    expect(buttons).toEqual(["Close"]);
    expect(repairs()).toEqual([]);
  });

  it("names the Notes, the reason and the cost beside what the core found, and changes nothing yet", async () => {
    core.checkDatabase.mockResolvedValue({ problems: ["Fixed 1 missing deck."] });
    await checkDatabase();
    const { text, buttons } = dialog();
    expect(text).toMatch(/^Fixed 1 missing deck\. 3 Notes share an ID with another Note An import tells Notes apart .* The repair gives all of them new IDs, .* then adds these Notes a second time\.$/);
    expect(buttons).toEqual([GIVE, "Close"]);
    expect(repairs()).toEqual([]);
  });

  it("asks only after the core's check, which may still change Notes", async () => {
    let finish!: (value: object) => void;
    core.checkDatabase.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const done = checkDatabase();
    await settled();
    expect(invoke).not.toHaveBeenCalled();
    expect(dialog().buttons).toEqual(["Close"]);
    finish({ problems: [] });
    await done;
    expect(dialog().buttons).toEqual([GIVE, "Close"]);
  });

  it("still tells what the core found when the GUIDs cannot be counted", async () => {
    shared = () => Promise.reject("no-profile");
    core.checkDatabase.mockResolvedValue({ problems: ["Fixed 1 missing deck."] });
    await checkDatabase();
    expect(dialog().text).toBe("Fixed 1 missing deck.");
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});

// The Mac's menu bar switches the profile beside a dialog.
describe("a report left open when another collection takes the place of its own", () => {
  it.each([
    ["Check Database", checkDatabase],
    ["Check Media", checkMedia],
    ["Empty Cards", emptyCards],
  ])("goes, for %s: its buttons would work on the new one", async (_, tool) => {
    core.checkMedia.mockResolvedValue({ report: "1 unused file", unused: ["a.png"], missing: [] });
    core.getEmptyCards.mockResolvedValue({ report: "", notes: [] });
    await tool();
    expect(dialog().html).not.toBe("");
    resetQueries();
    expect(dialog().html).toBe("");
  });
});

describe("the repair of shared GUIDs", () => {
  it("says how many Notes it changed, tells every screen and names the step to undo", async () => {
    const changes = vi.fn();
    const stop = onCollectionChange(changes);
    await checkDatabase();
    await press(GIVE);
    stop();
    expect(repairs()).toEqual([["shared_guids_repair", { step: "Give Notes Their Own IDs" }]]);
    expect(changes.mock.calls).toMatchObject([[{ changes: { note: true } }]]);
    const { text, buttons } = dialog();
    expect(text).toContain("2 Notes got a new ID.");
    expect(text).not.toContain("3 Notes share");
    expect(buttons).toEqual(["Close"]);
  });

  it("runs once however often it is pressed, and the dialog waits for it", async () => {
    let finish!: (value: ArrayBuffer) => void;
    repair = () => new Promise((resolve) => (finish = resolve));
    await checkDatabase();
    await press(GIVE);
    expect(dialog().html).toContain(`<button aria-busy="true">${GIVE}</button>`);
    await press(GIVE);
    await press("Close");
    expect(repairs()).toHaveLength(1);
    expect(dialog().text).toContain("3 Notes share");
    // The Mac's menu bar can still be used.
    await checkDatabase();
    await checkMedia();
    await emptyCards();
    expect(core.checkDatabase).toHaveBeenCalledTimes(1);
    expect(dialog().text).toContain("3 Notes share");
    finish(repaired(2));
    await settled();
    expect(dialog().text).toContain("2 Notes got a new ID.");
    await press("Close");
    expect(dialog().html).toBe("");
  });

  it("says so when it fails, and can be tried again", async () => {
    repair = () => Promise.reject("database or disk is full");
    await checkDatabase();
    await press(GIVE);
    expect(dialog().text).toContain("The Notes were not changed. database or disk is full");
    expect(dialog().buttons).toEqual([GIVE, "Close"]);
    repair = async () => repaired(2);
    await press(GIVE);
    expect(dialog().text).toContain("2 Notes got a new ID.");
    expect(dialog().text).not.toContain("not changed");
  });

  // An editor saves its Note whole, so text saved later would bring the old GUID back.
  it("saves what is typed in an editor first, and does nothing when that fails", async () => {
    const order: string[] = [];
    core.updateNotes.mockImplementation(async () => void order.push("saved"));
    repair = async () => (order.push("repaired"), repaired(2));
    await checkDatabase();
    const draft = openDraft(create(NoteSchema, { id: 1n, guid: "shared", fields: ["one"] }));
    draft.edit({ fields: ["typed"] });
    await press(GIVE);
    expect(order).toEqual(["saved", "repaired"]);

    core.updateNotes.mockRejectedValue(new CoreError(create(BackendErrorSchema, { message: "disk full", kind: BackendError_Kind.DB_ERROR })));
    await checkDatabase();
    draft.edit({ fields: ["typed again"] });
    await press(GIVE);
    expect(order).toEqual(["saved", "repaired"]);
    expect(dialog().text).toContain("The Notes were not changed. Your changes could not be saved.");
    discardUnsaved();
  });
});
