// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getConfigJson, setConfigJson, rwkvStatus, prepareRwkv, deckTree } = vi.hoisted(() => ({
  getConfigJson: vi.fn(), setConfigJson: vi.fn(), rwkvStatus: vi.fn(), prepareRwkv: vi.fn(), deckTree: vi.fn(),
}));
vi.mock("@/lib/anki/generated/core", () => ({ getConfigJson, setConfigJson, rwkvStatus, prepareRwkv, deckTree }));
vi.mock("./profiles", () => ({ appInfo: vi.fn(() => Promise.resolve({ dataDir: "/data" })) }));

import { getRwkvDailyList, readDueDeckTree, RwkvState, RWKV_DAILY_LIST_KEY, setRwkvDailyList } from "./rwkv";

const json = (v: unknown) => ({ json: new TextEncoder().encode(JSON.stringify(v)) });

beforeEach(() => {
  getConfigJson.mockReset();
  setConfigJson.mockReset();
});

describe("daily list key", () => {
  it("reads a stored true", async () => {
    getConfigJson.mockResolvedValue(json(true));
    expect(await getRwkvDailyList()).toBe(true);
    expect(getConfigJson.mock.calls[0][0]).toEqual({ val: RWKV_DAILY_LIST_KEY });
  });

  it("reads not-found and empty values as false", async () => {
    getConfigJson.mockRejectedValue(new Error("not found"));
    expect(await getRwkvDailyList()).toBe(false);
    getConfigJson.mockResolvedValue({ json: new Uint8Array() });
    expect(await getRwkvDailyList()).toBe(false);
  });

  it("writes a non-undoable JSON boolean", async () => {
    setConfigJson.mockResolvedValue({});
    await setRwkvDailyList(true);
    const arg = setConfigJson.mock.calls[0][0];
    expect(arg.key).toBe("hayakiRwkvDailyList");
    expect(arg.undoable).toBe(false);
    expect(new TextDecoder().decode(arg.valueJson)).toBe("true");
  });
});

it("waits for restoration and discards a count that triggered another replay", async () => {
  vi.useFakeTimers();
  try {
    for (const state of [RwkvState.PREPARING, RwkvState.READY, RwkvState.PREPARING, RwkvState.READY, RwkvState.READY]) {
      rwkvStatus.mockResolvedValueOnce({ enabled: true, state });
    }
    deckTree.mockResolvedValueOnce({ reviewCount: 5709, children: [] }).mockResolvedValueOnce({ reviewCount: 2000, children: [] });
    const tree = readDueDeckTree(new AbortController().signal);
    await vi.advanceTimersByTimeAsync(0);
    expect(deckTree).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(await tree).toMatchObject({ reviewCount: 2000 });
    expect(deckTree).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

describe("the names in the Deck tree", () => {
  // As the core returns it: each Deck by the last part of its name.
  const node = (name: string, ...children: unknown[]) => ({ name, children });
  const { NOT_PREPARED, PREPARING, READY, FAILED } = RwkvState;

  beforeEach(() => {
    vi.useFakeTimers();
    for (const mock of [rwkvStatus, prepareRwkv, deckTree]) mock.mockReset();
    deckTree.mockImplementation(() => Promise.resolve(node("", node("A", node("B", node("C")), node("D")), node("E"))));
  });
  afterEach(() => void vi.useRealTimers());

  it.each([
    ["is off", false, NOT_PREPARED, NOT_PREPARED],
    ["is ready", true, READY, READY],
    ["was not prepared yet", true, NOT_PREPARED, READY],
    ["cannot be prepared", true, NOT_PREPARED, NOT_PREPARED],
    ["had failed before", true, FAILED, READY],
    ["is still preparing after ten minutes", true, PREPARING, PREPARING],
  ])("are full names when RWKV %s", async (_, enabled, before, after) => {
    rwkvStatus.mockResolvedValueOnce({ enabled, state: before }).mockResolvedValue({ enabled, state: after });
    prepareRwkv.mockResolvedValue({ enabled, state: after });
    const read = readDueDeckTree(new AbortController().signal);
    await vi.runAllTimersAsync();
    const names = (tree: { name: string; children: never[] }): string[] => [tree.name, ...tree.children.flatMap(names)];
    expect(names((await read) as never)).toEqual(["", "A", "A::B", "A::B::C", "A::D", "E"]);
  });
});
