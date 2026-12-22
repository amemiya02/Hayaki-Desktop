// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "@bufbuild/protobuf";
import { describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ updateNotes: vi.fn() }));
vi.mock("./anki/generated/core", () => core);
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { NoteSchema } from "./anki/proto/anki/notes_pb";
import { appendLog, backupDate, beforeProfileClose, beforeProfileCloseFirst, canAutoSync, formatSize, onProfileClose } from "./lifecycle";
import { openDraft } from "./note-draft";

describe("backupDate", () => {
  it("reads the local date and time of a backup", () => {
    const date = backupDate("2026-11-21T20:23:14");
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()]).toEqual([
      2026, 10, 21, 20, 23, 14,
    ]);
  });
});

describe("formatSize", () => {
  it("picks a unit people read", () => {
    expect(formatSize(512, "en")).toBe("512 byte");
    expect(formatSize(1_234_567, "en")).toBe("1.2 MB");
    expect(formatSize(3_000, "en")).toBe("3 kB");
  });
});

describe("appendLog", () => {
  it("adds lines in order and skips a repeat of the last one", () => {
    let log = appendLog([], "starting", 1);
    log = appendLog(log, "starting", 2);
    log = appendLog(log, "1, 0, 5", 3);
    expect(log).toEqual([
      { at: 1, text: "starting" },
      { at: 3, text: "1, 0, 5" },
    ]);
  });

  it("keeps only the newest lines", () => {
    let log = appendLog([], "a", 1, 2);
    log = appendLog(log, "b", 2, 2);
    log = appendLog(log, "c", 3, 2);
    expect(log.map((e) => e.text)).toEqual(["b", "c"]);
  });
});

describe("canAutoSync", () => {
  it("syncs on open and close only when signed in, enabled and not restored", () => {
    expect(canAutoSync({ signedIn: true, autoSync: true, restored: false })).toBe(true);
    expect(canAutoSync({ signedIn: false, autoSync: true, restored: false })).toBe(false);
    expect(canAutoSync({ signedIn: true, autoSync: false, restored: false })).toBe(false);
    expect(canAutoSync({ signedIn: true, autoSync: true, restored: true })).toBe(false);
  });
});

describe("beforeProfileClose", () => {
  it("runs the registered handler until it is unregistered", async () => {
    const handler = vi.fn(async () => undefined);
    const off = onProfileClose(handler);
    await beforeProfileClose();
    off();
    await beforeProfileClose();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("lets the profile close when the handler fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const off = onProfileClose(async () => {
      throw new Error("offline");
    });
    await expect(beforeProfileClose()).resolves.toBe(true);
    off();
    error.mockRestore();
  });

  it("keeps the profile open when a first step is refused, without syncing", async () => {
    const sync = vi.fn(async () => undefined);
    const offSync = onProfileClose(sync);
    const offStep = beforeProfileCloseFirst(async () => false);
    await expect(beforeProfileClose()).resolves.toBe(false);
    expect(sync).not.toHaveBeenCalled();
    offStep();
    await expect(beforeProfileClose()).resolves.toBe(true);
    expect(sync).toHaveBeenCalledTimes(1);
    offSync();
  });

  it("runs first steps before the sync on close", async () => {
    const order: string[] = [];
    const offSync = onProfileClose(async () => void order.push("sync"));
    const offStep = beforeProfileCloseFirst(async () => void order.push("windows"));
    await beforeProfileClose();
    expect(order).toEqual(["windows", "sync"]);
    offStep();
    offSync();
  });

  it("tells when every question is answered, before the sync on close", async () => {
    const order: string[] = [];
    const offSync = onProfileClose(async () => void order.push("sync"));
    let agrees = false;
    const offStep = beforeProfileCloseFirst(async () => agrees);
    const answered = () => void order.push("answered");
    await beforeProfileClose(answered);
    expect(order).toEqual([]);
    agrees = true;
    await beforeProfileClose(answered);
    expect(order).toEqual(["answered", "sync"]);
    offStep();
    offSync();
  });

  it("saves what was typed during the sync on close", async () => {
    const draft = openDraft(create(NoteSchema, { id: 1n, fields: ["old"] }));
    const offSync = onProfileClose(async () => draft.edit({ fields: ["typed"] }));
    core.updateNotes.mockResolvedValue({});
    await beforeProfileClose();
    offSync();
    expect(core.updateNotes.mock.calls.map(([request]) => request.notes[0].fields)).toEqual([["typed"]]);
  });
});
