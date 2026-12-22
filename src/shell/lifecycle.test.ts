// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, listeners } = vi.hoisted(() => ({ invoke: vi.fn(), listeners: new Map<string, (event: { payload: unknown }) => void>() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => false }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, handler: (event: { payload: unknown }) => void) => {
    listeners.set(name, handler);
    return Promise.resolve(() => listeners.delete(name));
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { loading: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<typeof import("@/lib/i18n")>()), tr: (key: string) => key }));

import { beforeProfileCloseFirst, onProfileClose } from "@/lib/lifecycle";
import { useApp } from "@/lib/session-store";

import { answerShell } from "./Lifecycle";

/** What the shell was told, and the sync on close among it. */
let told: string[];
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const askToQuit = async () => {
  listeners.get("lifecycle://close-requested")!({ payload: null });
  await settled();
};

beforeEach(() => {
  told = [];
  invoke.mockReset().mockImplementation((command: string) => Promise.resolve(void told.push(command)));
  useApp.setState({ status: "ready" });
});

describe("a request to quit", () => {
  it("is taken back when the page starts over: whoever asked about it is gone", async () => {
    const stop = answerShell();
    await settled();
    expect(told).toEqual(["lifecycle_close_cancel"]);
    stop();
  });

  it("is taken back when unsaved work is kept, and goes on once it is given up", async () => {
    const stop = answerShell();
    await settled();
    told = [];
    let agrees = false;
    const offStep = beforeProfileCloseFirst(async () => agrees);
    const offSync = onProfileClose(async () => void told.push("sync"));
    await askToQuit();
    expect(told).toEqual(["lifecycle_close_ack", "lifecycle_close_cancel"]);

    told = [];
    agrees = true;
    await askToQuit();
    // A second request quits at once from here on: only the sync would be cut short.
    expect(told).toEqual(["lifecycle_close_ack", "lifecycle_close_answered", "sync", "lifecycle_quit"]);
    offStep();
    offSync();
    stop();
  });
});
