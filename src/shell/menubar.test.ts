// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it, vi } from "vitest";

const menuApi = vi.hoisted(() => {
  let nextRid = 1;
  const handles = {
    replaced: [] as { rid: number; close: ReturnType<typeof vi.fn> }[],
    createdMenus: [] as { rid: number; close: ReturnType<typeof vi.fn>; setAsAppMenu: ReturnType<typeof vi.fn> }[],
    createdSubmenus: [] as { rid: number; close: ReturnType<typeof vi.fn>; setAsWindowsMenuForNSApp: ReturnType<typeof vi.fn>; setAsHelpMenuForNSApp: ReturnType<typeof vi.fn> }[],
  };
  return {
    handles,
    Menu: {
      new: vi.fn(async () => {
        const rid = nextRid++;
        const handle = {
          rid,
          close: vi.fn(async () => undefined),
          setAsAppMenu: vi.fn(async () => {
            const old = { rid: 1000 + rid, close: vi.fn(async () => undefined) };
            handles.replaced.push(old);
            return old;
          }),
        };
        handles.createdMenus.push(handle);
        return handle;
      }),
    },
    Submenu: {
      new: vi.fn(async () => {
        const rid = nextRid++;
        const handle = {
          rid,
          close: vi.fn(async () => undefined),
          setAsWindowsMenuForNSApp: vi.fn(async () => undefined),
          setAsHelpMenuForNSApp: vi.fn(async () => undefined),
        };
        handles.createdSubmenus.push(handle);
        return handle;
      }),
    },
  };
});

vi.mock("@tauri-apps/api/menu", () => ({ Menu: menuApi.Menu, Submenu: menuApi.Submenu }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<object>()), tr: (key: string) => key, trLabel: (key: string) => key }));

import type { Phase } from "@/lib/study/session";

import { buildMenus, installMenuBar, studyHasCard } from "./menubar";
import type { NativeItem } from "./native-menu";

const state = { route: { name: "study", deckId: 1n } as const, undo: "Undo Answer Card", redo: "Redo", sidebarHidden: false, inspectorShown: false, cardUp: true, deck: undefined, syncing: false };

function item(changes: Partial<Parameters<typeof buildMenus>[0]>, label: string): Exclude<NativeItem, "-"> {
  const found = buildMenus({ ...state, ...changes }).menus.flatMap((menu) => menu.items).find((each) => each !== "-" && each.label === label);
  if (!found || found === "-") throw new Error(`no ${label} in the menus`);
  return found;
}

describe("the menu bar", () => {
  it("stays as it is from one Card to the next", () => {
    const phases: Phase[] = ["question", "answer", "loading", "question"];
    expect(phases.map((phase) => studyHasCard("study", phase))).toEqual([true, true, true, true]);
  });

  it("offers the Card's commands only while there is a Card", () => {
    for (const phase of ["finished", "timebox"] as const) expect(studyHasCard("study", phase)).toBe(false);
    // The session's phase outlives the visit to Study.
    expect(studyHasCard("decks", "question")).toBe(false);
    expect(item({}, "studying-show-answer").enabled).toBe(true);
    expect(item({ cardUp: false }, "studying-show-answer").enabled).toBe(false);
  });

  it("keeps Undo and Redo on with nothing to redo in the collection, for text being typed", () => {
    expect(item({ redo: "Redo" }, "Redo").enabled ?? true).toBe(true);
    expect(item({ undo: "Undo" }, "Undo").enabled ?? true).toBe(true);
  });

  it("closes the previous app menu handle returned by setAsAppMenu on every install", async () => {
    await installMenuBar("Hayaki", [{ label: "Hide", predefined: "Hide" }], [{ label: "Edit", items: [{ label: "Copy", predefined: "Copy" }] }]);
    expect(menuApi.handles.replaced).toHaveLength(1);
    expect(menuApi.handles.replaced[0].close).toHaveBeenCalledTimes(1);

    await installMenuBar("Hayaki", [{ label: "Hide", predefined: "Hide" }], [{ label: "Edit", items: [{ label: "Copy", predefined: "Copy" }] }]);
    expect(menuApi.handles.replaced).toHaveLength(2);
    expect(menuApi.handles.replaced[1].close).toHaveBeenCalledTimes(1);
    expect(menuApi.handles.createdMenus[0].close).toHaveBeenCalledTimes(1);
  });
});
