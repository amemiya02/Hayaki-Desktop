// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

const sources = import.meta.glob<string>(["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}"], { query: "?raw", import: "default", eager: true });

/** Listeners that act while a dialog is open, how many of them, and why they may. */
const HEARS_THROUGH_DIALOGS: Record<string, [listeners: number, why: string]> = {
  "/src/components/editor/AudioRecorder.tsx": [1, "records into the field it sits beside"],
  "/src/components/editor/FieldsEditor.tsx": [1, "moves the focus to the tags, which a dialog takes back"],
  "/src/components/editor/ImageHandle.tsx": [1, "Escape puts the image's handle away"],
  "/src/lib/pointer-drag.ts": [1, "Escape ends the drag under way"],
  "/src/screens/image-occlusion/MaskEditor.tsx": [1, "only notices that Space was let go"],
  "/src/shell/SecondaryWindow.tsx": [1, "Ctrl+W closes Settings"],
  "/src/shell/accelerators-hook.ts": [1, "stops the web view's own shortcuts"],
};

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

describe("a key heard by the whole window", () => {
  // It counts checks; that a check comes before everything the listener does is for the reader to see.
  it("does nothing while a dialog is open: it asks something, or another collection is on its way in", () => {
    const unchecked = Object.entries(sources).flatMap(([path, text]) => {
      const listeners = count(text, /addEventListener\(\s*["'`]key(?:down|up|press)/g);
      const checks = count(text, /\[role=dialog\]|\|\| dialogCovered\(\)|popupOpen\(\)/g);
      return listeners > checks ? [[path, listeners - checks]] : [];
    });
    expect(Object.fromEntries(unchecked)).toEqual(Object.fromEntries(Object.entries(HEARS_THROUGH_DIALOGS).map(([path, [listeners]]) => [path, listeners])));
  });
});
