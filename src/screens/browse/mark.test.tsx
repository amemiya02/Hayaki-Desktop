// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ addNoteTags: vi.fn(), removeNoteTags: vi.fn(), searchNotes: vi.fn(), getUndoStatus: vi.fn(), undo: vi.fn() }));
vi.mock("@/lib/anki/generated/core", async (original) => ({ ...(await original<object>()), ...core }));

const toasts = vi.hoisted(() => [] as { text: string; action?: { label: string; onClick: () => void } }[]);
vi.mock("sonner", () => ({
  toast: Object.assign((text: string, options?: { action: { label: string; onClick: () => void } }) => toasts.push({ text, action: options?.action }), { error: vi.fn(), dismiss: vi.fn() }),
}));

import { useBrowseActions, type ActionContext, type CurrentState } from "./actions";

const refresh = vi.fn(async () => undefined);

/** The browser's actions with these rows selected and the first one's Note marked or not. */
function actions(selected: bigint[], marked: boolean, mode: ActionContext["mode"] = "notes") {
  let run!: ReturnType<typeof useBrowseActions>["run"];
  const current: CurrentState = { card: null, noteId: 1n, marked };
  const context = { mode, selected: () => selected, current: selected[0], refresh, search: () => undefined, afterRemove: refresh };
  function Screen() {
    run = useBrowseActions(context, current).run;
    return null;
  }
  renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <Screen />
    </QueryClientProvider>,
  );
  return run;
}

beforeEach(() => {
  toasts.length = 0;
  vi.clearAllMocks();
  core.getUndoStatus.mockResolvedValue({ undo: "Update Tag", redo: "", lastStep: 7 });
  core.undo.mockResolvedValue({ operation: "Update Tag" });
});

it("says that Toggle Mark marked the Note, and takes it back", async () => {
  core.addNoteTags.mockResolvedValue({ count: 1 });
  actions([1n], false)("toggleMark");
  await vi.waitFor(() => expect(toasts).toHaveLength(1));
  expect(toasts[0].text).toBe("Marked 1 Note");
  expect(toasts[0].action, "the notice offers Undo").toBeDefined();
  toasts[0].action!.onClick();
  await vi.waitFor(() => expect(core.undo).toHaveBeenCalledOnce());
  expect(refresh).toHaveBeenCalledOnce();
});

it("says how many Notes it unmarked", async () => {
  core.searchNotes.mockResolvedValue({ ids: [1n, 2n] });
  core.removeNoteTags.mockResolvedValue({ count: 2 });
  actions([11n, 12n, 21n], true, "cards")("toggleMark");
  await vi.waitFor(() => expect(toasts).toHaveLength(1));
  expect(toasts[0].text).toBe("Unmarked 2 Notes");
  expect(toasts[0].action).toBeDefined();
});

it("offers no Undo when nothing changed, since the last step is another one", async () => {
  core.addNoteTags.mockResolvedValue({ count: 0 });
  actions([1n], false)("toggleMark");
  await vi.waitFor(() => expect(toasts).toHaveLength(1));
  expect(toasts[0].action).toBeUndefined();
});
