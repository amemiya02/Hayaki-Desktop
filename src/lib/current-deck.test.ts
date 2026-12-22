// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The core as far as undo and the current Deck go: numbered steps, newest
 * first (`rslib/src/undo/mod.rs`), and one study queue that is kept until a
 * step of a kind that rebuilds it (`requires_study_queue_rebuild` in `ops.rs`).
 */
const engine = vi.hoisted(() => {
  interface Step {
    op: string;
    counter: number;
    /** The Decks this step left, oldest first. */
    left: bigint[];
  }
  const keepsQueue = ["Set Flag", "Update Note"];
  const state = { steps: [] as Step[], redo: [] as string[], counter: 0, current: 1n, queueOf: null as bigint | null };
  const does = (op: string, left: bigint[] = []) => {
    state.redo = [];
    state.steps.unshift({ op, counter: ++state.counter, left });
    if (!keepsQueue.includes(op)) state.queueOf = null;
  };
  return {
    state,
    does,
    /** Whose Cards Study is given. */
    studied: () => (state.queueOf ??= state.current),
    undo: () => {
      const step = state.steps.shift();
      if (!step) throw new Error("nothing to undo");
      state.counter++;
      state.redo.push(step.op);
      if (step.left.length) state.current = step.left[0];
      if (!keepsQueue.includes(step.op)) state.queueOf = null;
    },
    core: {
      getUndoStatus: vi.fn(() => Promise.resolve({ undo: state.steps[0]?.op ?? "", redo: "", lastStep: state.counter })),
      setCurrentDeck: ({ did }: { did: bigint }) => {
        const left = state.current;
        state.current = did;
        if (did !== left) does("Select Deck", [left]);
        else {
          // Nothing changed, and still the redo queue is emptied (`begin_step`).
          state.counter++;
          state.redo = [];
        }
        return Promise.resolve();
      },
      mergeUndoEntries: ({ val: target }: { val: number }) => {
        const index = state.steps.findIndex((s) => s.counter === target);
        if (index < 0) return Promise.reject(new Error("target undo op not found"));
        const merged = state.steps.splice(0, index).reverse();
        state.steps[0].left.push(...merged.flatMap((s) => s.left));
        state.counter = target;
        return Promise.resolve();
      },
    },
  };
});
vi.mock("@/lib/anki/generated/core", () => engine.core);
const names: Record<string, string> = { "browsing-select-deck": "Select Deck", "actions-add-deck": "Add Deck", "decks-delete-deck": "Delete Deck" };
vi.mock("@/lib/i18n", () => ({ tr: (key: string) => names[key] ?? key }));

import { makeCurrent } from "./current-deck";

const { state, does, studied, undo } = engine;
const ops = () => state.steps.map((s) => s.op);

describe("making a Deck current", () => {
  beforeEach(() => {
    Object.assign(state, { steps: [], redo: [], counter: 0, current: 1n, queueOf: null });
  });

  it.each(["Delete Deck", "Add Deck"])("is part of the %s step it follows, so one Undo reverts both", async (op) => {
    does(op);
    const { counter } = state;
    await makeCurrent(2n);
    await makeCurrent(3n);
    expect(ops()).toEqual([op]);
    // A notice offering Undo for that step stays good.
    expect(state.counter).toBe(counter);
    undo();
    expect(state.current).toBe(1n);
  });

  it("is one step however many Decks were passed through", async () => {
    does("Answer Card");
    await makeCurrent(2n);
    await makeCurrent(3n);
    await makeCurrent(4n);
    expect(ops()).toEqual(["Select Deck", "Answer Card"]);
    undo();
    expect(state.current).toBe(1n);
  });

  it.each(["Answer Card", "Set Flag", "Update Note"])("never joins an %s step", async (op) => {
    does(op);
    await makeCurrent(2n);
    expect(ops()).toEqual(["Select Deck", op]);
  });

  it("gives Study the Cards of the Deck that Undo brought back", async () => {
    studied();
    does("Set Flag");
    await makeCurrent(2n);
    expect(studied()).toBe(2n);
    undo();
    await makeCurrent(1n);
    expect(studied()).toBe(1n);
  });

  it("does not take along a step that landed meanwhile", async () => {
    does("Delete Deck");
    engine.core.getUndoStatus.mockImplementationOnce(() => {
      const status = { undo: "Delete Deck", redo: "", lastStep: state.counter };
      does("Update Note"); // An editor saves right after the status was read.
      return Promise.resolve(status);
    });
    await makeCurrent(2n);
    expect(ops()).toEqual(["Select Deck", "Update Note", "Delete Deck"]);
  });

  it("changes the Deck when the step before it cannot be joined", async () => {
    does("Delete Deck");
    state.counter++; // A change that skips the undo queue moves the counter past the step.
    await makeCurrent(3n);
    expect(state.current).toBe(3n);
  });
});
