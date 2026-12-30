// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { expect, it } from "vitest";

import cardPage from "../../src-tauri/card/card.js?raw";

class Input {
  id = "typeans";
  isContentEditable = false;
}

/** Runs the card page's script on a page that holds nothing, and hands back its keydown listener and what it posts. */
function loadCardPage() {
  const posted: { type: string; cmd?: string }[] = [];
  let keydown: (event: object) => void = () => undefined;
  const window = { parent: { postMessage: (message: { type: string }) => posted.push(message) }, addEventListener: () => undefined };
  const document = { addEventListener: (type: string, listener: typeof keydown) => void (type === "keydown" && (keydown = listener)) };
  new Function("window", "document", "HTMLInputElement", "HTMLTextAreaElement", "HTMLElement", cardPage)(window, document, Input, class {}, Input);
  return { posted, press: (event: object) => keydown(event) };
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
