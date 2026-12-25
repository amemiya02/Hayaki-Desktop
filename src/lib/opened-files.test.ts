// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, listen, importPackage, toast } = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn(),
  importPackage: vi.fn(),
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen }));
vi.mock("./import", () => ({ importPackage }));
vi.mock("sonner", () => ({ toast }));
vi.mock("./i18n", async (original) => ({ ...(await original<typeof import("./i18n")>()), tr: (key: string) => key }));

import { receiveOpenedFiles } from "./opened-files";
import { useApp } from "./session-store";

/** The files the shell holds, handed over once as it does. */
let held: string[];
let stop: () => void;
const imported = () => importPackage.mock.calls.map(([path]) => path);
/** The shell receives `paths` while the app runs. */
const open = (...paths: string[]) => {
  held.push(...paths);
  listen.mock.calls[0][1]();
};

beforeEach(() => {
  held = [];
  for (const fn of [invoke, listen, importPackage, toast, toast.error]) fn.mockReset();
  invoke.mockImplementation(() => Promise.resolve(held.splice(0)));
  listen.mockResolvedValue(() => undefined);
  importPackage.mockResolvedValue(undefined);
});
afterEach(() => stop());

describe("files the app is opened with", () => {
  it("imports the file it was started with once the profile is open", async () => {
    useApp.setState({ status: "starting" });
    held = ["/a.apkg"];
    stop = receiveOpenedFiles();
    await vi.waitFor(() => expect(held).toEqual([]));
    expect(imported()).toEqual([]);

    useApp.setState({ status: "ready" });
    await vi.waitFor(() => expect(imported()).toEqual(["/a.apkg"]));
    expect(toast).not.toHaveBeenCalled();
  });

  it("imports files opened while it runs one after another", async () => {
    useApp.setState({ status: "ready" });
    stop = receiveOpenedFiles();
    let close!: () => void;
    importPackage.mockImplementationOnce(() => new Promise<void>((resolve) => (close = resolve)));
    open("/a.apkg");
    await vi.waitFor(() => expect(imported()).toEqual(["/a.apkg"]));
    open("/b.apkg");
    await vi.waitFor(() => expect(held).toEqual([]));
    await Promise.resolve();
    expect(imported()).toEqual(["/a.apkg"]);

    close();
    await vi.waitFor(() => expect(imported()).toEqual(["/a.apkg", "/b.apkg"]));
  });

  it("says that a file waits while no profile is open", async () => {
    useApp.setState({ status: "choose-profile" });
    stop = receiveOpenedFiles();
    open("/a.apkg");
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("qt-misc-deck-will-be-imported-when-a", expect.anything()));
    expect(imported()).toEqual([]);

    useApp.setState({ status: "ready" });
    await vi.waitFor(() => expect(imported()).toEqual(["/a.apkg"]));
  });

  it("goes on with the next file after one that failed", async () => {
    useApp.setState({ status: "ready" });
    stop = receiveOpenedFiles();
    importPackage.mockRejectedValueOnce(new Error("broken"));
    open("/a.apkg", "/b.apkg");
    await vi.waitFor(() => expect(imported()).toEqual(["/a.apkg", "/b.apkg"]));
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});
