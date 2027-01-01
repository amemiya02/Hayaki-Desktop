// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it, vi } from "vitest";

import { commandFor } from "@/screens/study/keys";
import { chordAction } from "@/shell/window-keys";

import cardPage from "../../src-tauri/card/card.js?raw";

class Input {
  id = "typeans";
  isContentEditable = false;
  isConnected = true;
  focused = 0;
  focus() {
    this.focused++;
  }
}

/** Runs the card page's script on a page that holds nothing, and hands back its listeners and what it posts. */
function loadCardPage(platform = "Windows NT 10.0") {
  const posted: { type: string; cmd?: string }[] = [];
  const listeners: Record<string, (event: object) => void> = {};
  const addEventListener = (type: string, listener: (event: object) => void) => void (listeners[type] = listener);
  const noopList = { add: () => undefined, remove: () => undefined, toggle: () => undefined };
  const qa = { classList: noopList, style: { opacity: "" }, innerHTML: "", getElementsByTagName: () => [] };
  const css = { textContent: "" };
  const elements: Record<string, object | null> = { qa, "card-css": css, typeans: null };
  const parent = { postMessage: (message: { type: string }) => posted.push(message) };
  const window = { parent, addEventListener, scrollTo: () => undefined };
  const document = {
    body: { className: "" },
    activeElement: {} as object,
    documentElement: { classList: noopList, dir: "ltr", lang: "", style: { setProperty: () => undefined } },
    getElementById: (id: string) => elements[id] ?? null,
    addEventListener,
    execCommand: () => true,
  };
  new Function("window", "document", "navigator", "requestAnimationFrame", "HTMLInputElement", "HTMLTextAreaElement", "HTMLElement", cardPage)(
    window,
    document,
    { userAgent: platform },
    (fn: () => void) => fn(),
    Input,
    class {},
    Input,
  );
  const send = (type: string, event: object = {}) => listeners[type]?.(event);
  /** The focus comes back to the page, as the interface gives it: no field of the page has it. */
  const focusPage = () => {
    document.activeElement = document.body;
    send("focus");
  };
  /** Renders new card HTML on the page and waits until the card page reports `shown`. */
  const renderCard = async (message: Record<string, unknown> = {}) => {
    send("message", { source: parent, data: { target: "hayaki-card", type: "render", html: "<div>card</div>", side: "question", focus: false, ...message } });
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { posted, document, press: (event: object) => send("keydown", event), send, focusPage, renderCard };
}

it("Enter in the typed answer shows the answer, but not while it confirms a candidate", () => {
  const { posted, press } = loadCardPage();
  let prevented = 0;
  const enter = (event: { keyCode: number; isComposing: boolean }) => {
    posted.length = 0;
    prevented = 0;
    press({ key: "Enter", code: "Enter", target: new Input(), preventDefault: () => prevented++, ...event });
    return { commands: posted.map(({ cmd }) => cmd), prevented };
  };
  expect(enter({ keyCode: 13, isComposing: false })).toEqual({ commands: ["ans"], prevented: 1 });
  expect(enter({ keyCode: 229, isComposing: true }), "Chromium, while the candidate is still open").toEqual({ commands: [], prevented: 0 });
  expect(enter({ keyCode: 229, isComposing: false }), "WKWebView, which has ended the composition by then").toEqual({ commands: [], prevented: 0 });
});

const KEYS = [
  ...[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => ({ key: letter.toLowerCase(), code: `Key${letter}` })),
  ...[..."0123456789"].map((digit) => ({ key: digit, code: `Digit${digit}` })),
  ...[["=", "Equal"], ["-", "Minus"], ["/", "Slash"], [",", "Comma"], ["[", "BracketLeft"], ["\\", "Backslash"], [" ", "Space"]].map(([key, code]) => ({ key, code })),
  ...["Enter", "Escape", "Tab", "Backspace", "Delete", "Insert", "Home", "End", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "F5", "F11"].map((key) => ({ key, code: key })),
];
type Chord = ReturnType<typeof chords>[number];
/** Every key with these modifiers, with and without Shift. */
const chords = (mods: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }) =>
  [false, true].flatMap((shiftKey) =>
    KEYS.map(({ key, code }) => ({ key: shiftKey ? key.toUpperCase() : key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey, repeat: false, keyCode: 0, isComposing: false, altGraph: false, ...mods })),
  );
const name = ({ ctrlKey, metaKey, altKey, shiftKey, code }: Chord) => [ctrlKey && "Ctrl", metaKey && "Cmd", altKey && "Alt", shiftKey && "Shift", code].filter(Boolean).join("+");

/** Of these chords, pressed in the typed answer, those that reach the interface. Each is cancelled, or the menu bar would run it as well. */
function leaveTheField(pressed: Chord[], platform?: string): string[] {
  const { posted, press } = loadCardPage(platform);
  return pressed
    .filter((chord) => {
      posted.length = 0;
      let prevented = false;
      press({ ...chord, target: new Input(), preventDefault: () => (prevented = true), getModifierState: (key: string) => key === "AltGraph" && chord.altGraph });
      const sent = posted.filter(({ type }) => type === "key");
      if (sent.length) expect([sent, prevented]).toEqual([[expect.objectContaining({ key: chord.key, code: chord.code, ctrlKey: chord.ctrlKey, metaKey: chord.metaKey })], true]);
      return sent.length > 0;
    })
    .map(name);
}
/** What Study and the window do with Ctrl or Cmd, but for the chords that undo, redo and delete text. */
const ofTheApp = (pressed: Chord[]) => pressed.filter((chord) => (chordAction(chord) || commandFor(chord, "question")) && !/^(?:KeyZ|KeyY|Delete|Backspace|Escape)$/.test(chord.code)).map(name);

it.each([
  ["Windows NT 10.0", { ctrlKey: true }],
  ["X11; Linux x86_64", { ctrlKey: true }],
  ["Macintosh; Intel Mac OS X 10_15_7", { metaKey: true }],
])("the app's own chords work in the typed answer, and no other: %s", (platform, mods) => {
  for (const pressed of [chords(mods), chords({ ...mods, altKey: true })]) {
    expect(leaveTheField(pressed, platform)).toEqual(ofTheApp(pressed));
  }
  expect(leaveTheField(chords(mods), platform)).toEqual(expect.arrayContaining(Object.keys(mods).map((mod) => `${mod === "ctrlKey" ? "Ctrl" : "Cmd"}+KeyK`)));
});

it("keys that edit the typed answer stay in it", () => {
  const mac = "Macintosh; Intel Mac OS X 10_15_7";
  expect(leaveTheField(chords({}))).toEqual([]);
  expect(leaveTheField(chords({ altKey: true }), mac)).toEqual([]);
  expect(leaveTheField(chords({ ctrlKey: true }), mac), "Control+K deletes to the end of the line").toEqual([]);
  expect(leaveTheField(chords({ ctrlKey: true, altKey: true }).map((chord) => ({ ...chord, altGraph: true }))), "AltGr+E types \u20ac").toEqual([]);
  expect(leaveTheField(chords({ ctrlKey: true }).map((chord) => ({ ...chord, isComposing: true }))), "an input method is at work").toEqual([]);
  expect(leaveTheField(chords({ ctrlKey: true }).map((chord) => ({ ...chord, keyCode: 229 }))), "an input method is at work").toEqual([]);
});

it("full screen is left to the menu bar of macOS, which has it wherever a Card is shown", () => {
  const { posted, press } = loadCardPage("Macintosh; Intel Mac OS X 10_15_7");
  const preventDefault = vi.fn();
  press({ key: "f", code: "KeyF", ctrlKey: true, metaKey: true, target: new Input(), preventDefault, getModifierState: () => false });
  expect(posted.filter(({ type }) => type === "key")).toEqual([]);
  expect(preventDefault).not.toHaveBeenCalled();
});

describe("when what the chord opened has closed", () => {
  const ctrl = (key: string, field: Input) => ({ key, code: `Key${key.toUpperCase()}`, ctrlKey: true, target: field, preventDefault: () => undefined, getModifierState: () => false });
  const opened = () => {
    const page = loadCardPage();
    const field = new Input();
    page.press(ctrl("k", field));
    return { ...page, field };
  };

  it("the typed answer has the focus again, once", () => {
    const { field, focusPage } = opened();
    focusPage();
    focusPage();
    expect(field.focused).toBe(1);
  });

  it("nothing takes the focus from what the person chose on the Card since", () => {
    const { field, send, focusPage } = opened();
    send("pointerdown");
    focusPage();
    expect(field.focused).toBe(0);
  });

  it("a Card that is gone does not get it", () => {
    const { field, focusPage } = opened();
    field.isConnected = false;
    focusPage();
    expect(field.focused).toBe(0);
  });

  it("keeps the typed answer focused after a dialog opens on blur (e.g. Edit chosen from the command palette)", () => {
    const { field, document, send, focusPage } = opened();
    // Command palette closes and gives focus back to the typed answer.
    focusPage();
    expect(field.focused).toBe(1);
    document.activeElement = field;
    // The chosen command (Edit) opens a dialog without a leavesField chord, blurring the iframe.
    send("blur");
    // When Edit closes, focus returns to the card page.
    focusPage();
    expect(field.focused).toBe(2);
  });

  it("does not focus a field on return when blur happened while no field had focus", () => {
    const { document, send, focusPage } = loadCardPage();
    const field = new Input();
    document.activeElement = document.body;
    send("blur");
    focusPage();
    expect(field.focused).toBe(0);
  });

  it("clears the remembered field when the Card re-renders", async () => {
    const { document, send, focusPage, renderCard } = loadCardPage();
    const field = new Input();
    document.activeElement = field;
    send("blur");
    await renderCard({ html: "<div>next</div>", side: "question", focus: false });
    focusPage();
    expect(field.focused).toBe(0);
  });
});
