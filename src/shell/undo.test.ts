// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { core, toast } = vi.hoisted(() => ({
  core: { getUndoStatus: vi.fn(), undo: vi.fn(), redo: vi.fn() },
  toast: Object.assign(vi.fn((_message: string, _options?: { action?: { onClick(): void } }) => 7), { error: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock("@/lib/anki/generated/core", () => core);
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@/lib/i18n", () => ({ tr: (key: string) => key, t: (key: string) => key, makeStrings: () => () => "" }));
vi.mock("sonner", () => ({ toast }));

import { BackendError_Kind, BackendErrorSchema } from "@/lib/anki/proto/anki/backend_pb";
import { OpChangesSchema } from "@/lib/anki/proto/anki/collection_pb";
import { announceChanges, CoreError } from "@/lib/anki/transport";
import { useNav } from "@/lib/nav";

import { runUndo, undoableToast } from "./undo";

/** The step the core would undo next. */
let step = 0;
const change = (undo = "Bury") => {
  step++;
  core.getUndoStatus.mockResolvedValue({ undo, redo: "", lastStep: step });
};
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const announced = async () => {
  announceChanges(create(OpChangesSchema, { card: true }));
  await settled();
};
const press = async () => {
  toast.mock.calls.at(-1)?.[1]?.action?.onClick();
  await settled();
};

beforeEach(() => {
  for (const fn of [core.getUndoStatus, core.undo, toast, toast.error, toast.dismiss]) fn.mockClear();
  core.undo.mockReset().mockResolvedValue({ operation: "Bury" });
  useNav.setState({ route: { name: "decks" } });
});

describe("a notice with Undo", () => {
  it("undoes the step it tells about", async () => {
    change();
    await undoableToast("Buried");
    await announced();
    expect(toast.dismiss).not.toHaveBeenCalled();
    await press();
    expect(core.undo).toHaveBeenCalledTimes(1);
  });

  it("goes when another step follows, and never undoes that one", async () => {
    change();
    await undoableToast("Buried");
    change("Answer Card");
    await press();
    expect(core.undo).not.toHaveBeenCalled();
    await announced();
    expect(toast.dismiss).toHaveBeenCalledWith(7);
  });

  it("offers no Undo when there is nothing to undo", async () => {
    core.getUndoStatus.mockResolvedValue({ undo: "", redo: "", lastStep: step });
    await undoableToast("Exported");
    expect(toast).toHaveBeenCalledWith("Exported");
  });
});

describe("Undo", () => {
  const refuse = (kind: BackendError_Kind) => core.undo.mockRejectedValueOnce(new CoreError(create(BackendErrorSchema, { kind, message: "disk full" })));

  it("says there is nothing to undo only when that is so", async () => {
    refuse(BackendError_Kind.UNDO_EMPTY);
    await runUndo();
    expect(toast).toHaveBeenLastCalledWith("actions-nothing-to-undo");
    refuse(BackendError_Kind.DB_ERROR);
    await runUndo();
    expect(toast.error).toHaveBeenCalledWith("disk full");
  });
});
