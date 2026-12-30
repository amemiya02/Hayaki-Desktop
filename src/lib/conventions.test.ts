// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it, vi } from "vitest";

import { appearanceTokens, themes } from "@/lib/themes";

import { actions, declarationOf, functionsOf, importPath, isReference, memberName, type Node, outcomes, parse, type Source } from "../../scripts/conventions-syntax";

/**
 * Conventions that used to live only in DESIGN.md and in comments. Most hold
 * everywhere. A few were broken before they were checked: those count what each
 * file still has, and fail on one more as well as on a count that is now too
 * high, so the lists only shrink.
 */
const files = import.meta.glob<string>(
  ["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}", "!/src/lib/anki/generated/**", "!/src/lib/anki/proto/**"],
  { query: "?raw", import: "default", eager: true },
);

/** The app's code by its path under src, without tests. */
const sources = Object.fromEntries(Object.entries(files).map(([path, text]) => [path.slice("/src/".length), parse(path.slice("/src/".length), text)]));

type Place = { 0: string; index: number };
type Find = (source: Source) => Place[];

/** What `pattern` matches inside strings, where class names and colours are. Comments and names of variables may say anything. */
const inStrings =
  (pattern: RegExp, except: (string: Node) => boolean = () => false): Find =>
  ({ nodes, text }) =>
    nodes
      .filter((node) => (node.type === "TemplateElement" || typeof node.value === "string") && !except(node))
      .flatMap((node) => [...text.slice(node.start, node.end).matchAll(pattern)].map((match) => ({ 0: match[0], index: node.start + match.index })));

/** The nodes of the parsed code that `is` picks. */
const inCode =
  (is: (node: Node, source: Source) => boolean): Find =>
  (source) =>
    source.nodes.filter((node) => is(node, source)).map(({ start, end }) => ({ 0: source.code.slice(start, end).replace(/\s+/g, " ").slice(0, 80), index: start }));

/** One line for each file that has more than it is allowed, or fewer than its entry says. */
function compare(find: Find, allowed: Record<string, number> = {}): string[] {
  return [...new Set([...Object.keys(sources), ...Object.keys(allowed)])].flatMap((file) => {
    const source = sources[file];
    const found = source ? find(source) : [];
    const limit = allowed[file] ?? 0;
    if (found.length === limit) return [];
    if (found.length < limit) return [`src/${file}: ${found.length} left, so ${found.length ? `lower its entry from ${limit} to ${found.length}` : "delete its entry"}`];
    const places = found.map(({ 0: match, index }) => `line ${source.text.slice(0, index).split("\n").length} ${match.trim()}`);
    return [`src/${file}: ${found.length} found, ${limit} allowed: ${places.join(", ")}`];
  });
}

const isTextField = (element: Node) => /^(?:input|textarea|\w*TextField)$/.test(element.name.name);

/** The browser's own dialogs, called or passed on. A `confirm` that is imported or declared is the app's. */
const nativeDialog = inCode((node) => {
  const own = /^(?:alert|confirm|prompt)$/;
  if (node.type === "MemberExpression") return own.test(memberName(node)) && /^(?:window|globalThis|self)$/.test(node.object.name);
  return own.test(node.name) && isReference(node) && !declarationOf(node.name, node);
});

const numberInput = inCode(
  (node) => node.type === "JSXAttribute" && node.name.name === "type" && isTextField(node.parent!) && outcomes(node.value).some(({ value }) => value === "number"),
);

const consoleLog = inCode((node) => node.type === "MemberExpression" && node.object.name === "console" && /^(?:log|debug)$/.test(memberName(node)));

/** A string that is a link to an id or a selector, where #add is no colour. */
function isFragment(string: Node): boolean {
  let use = string.parent!;
  while (/^(?:ConditionalExpression|LogicalExpression|TemplateLiteral|JSXExpressionContainer)$/.test(use.type)) use = use.parent!;
  if (use.type === "CallExpression") return use.callee.type === "MemberExpression" && /^(?:querySelector(?:All)?|closest|matches)$/.test(memberName(use.callee));
  return /^(?:href|xlinkHref)$/.test(use.name?.name ?? use.key?.name);
}

const hexColour = inStrings(/(?<![\w&]|url\(["']?|href=["']?)#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b/gi, isFragment);

// left-1/2 only centres, so it reads the same both ways.
const physicalSide = inStrings(
  /(?<![\w-])-?(?:(?:(?:scroll-)?[mp][lr]|left|right)-(?!1\/2)(?:\d|\[|\(|(?:auto|px|full)\b)[^\s"'`]*|(?:text|float|clear)-(?:left|right)\b|(?:border|rounded)-[lr]\b|rounded-[tb][lr]\b)/g,
);

/**
 * Text fields whose own handler does something for the Enter that confirms a
 * Chinese or Japanese candidate, which it does not do for a letter. That Enter
 * comes with keyCode 229, and in WKWebView with isComposing already false.
 */
const unguardedEnter = inCode((node) => {
  if (node.type !== "JSXAttribute" || !/^onKey(?:Down|Up|Press)(?:Capture)?$/.test(node.name.name) || !isTextField(node.parent!)) return false;
  const held = { keyCode: 229, isComposing: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  return functionsOf(node.value).some((handler) => {
    const letter = actions(handler, { ...held, key: "a", code: "KeyA" });
    return [...actions(handler, { ...held, key: "Enter", code: "Enter" })].some((action) => !letter.has(action));
  });
});

/** A function that only does what errorMessage does. */
const errorMessageCopy = inCode((node, { code }) => {
  const body = node.body?.type === "BlockStatement" && node.body.body.length === 1 ? node.body.body[0].argument : node.body;
  return /Function/.test(node.type) && !!body && /^(\w+)instanceofError\?\1\.message:String\(\1\)$/.test(code.slice(body.start, body.end).replace(/\s/g, ""));
});

/** What a comment cites that `docs` does not have: a document by name or path, its heading, an ADR. */
function missingCitations(comments: string, docs: Record<string, string>): string[] {
  const paths = Object.keys(docs);
  // radius.md is a size. A document is DESIGN.md, docs/plugins.md, or a name with its heading.
  const documents = [...comments.matchAll(/(?<![\w:/.-])([\w./-]*\w\.md)\b(?: › ([^\n.,:;)*]+))?/g)].filter(([, name, heading]) => heading || /^[A-Z]|[/-]/.test(name));
  const hasHeading = (doc: string, cited: string) =>
    [...docs[doc].matchAll(/^#+ (.+)$/gm)].some(([, title]) => {
      // "Study Strip (Signature)" and "Inputs / Fields" go by their first words, and a sentence may go on after them.
      const [short] = title.split(/:| [(/]/);
      return title.startsWith(cited.trim()) || (cited.startsWith(short) && !/^\w/.test(cited.slice(short.length)));
    });
  return [
    ...documents.filter(([, name, heading]) => !paths.some((doc) => doc.endsWith(`/${name}`) && (!heading || hasHeading(doc, heading)))),
    ...[...comments.matchAll(/(?<!Android )\bADR[ -](\d{4})\b/g)].filter(([, number]) => !paths.some((doc) => doc.startsWith(`/docs/adr/${number}-`))),
  ].map(([citation]) => citation);
}

describe("each check tells what breaks a rule from what only looks like it", () => {
  const field = (attributes: string) => `<TextField ${attributes} />`;
  const CASES: [what: string, find: Find, breaks: string[], fine: string[]][] = [
    [
      "a native dialog",
      nativeDialog,
      ['confirm(tr("actions-delete"))', "confirm(name)", 'globalThis.confirm("Sure?")', 'window\n  .confirm("Sure?")', "failed.catch(alert)", 'window["prompt"]("Name")'],
      ['import { confirm } from "@/components/confirm"; confirm(options)', "function ask(prompt: () => void) { prompt() }", 'ask({ confirm: tr("actions-delete") })', "editor.prompt()"],
    ],
    ["a number input", numberInput, ['<input type={d ? "number" : "text"} />', field('type="number"')], [field('type={kind === "number" ? "text" : "email"}'), '<Chip type="number" />']],
    ["console.log", consoleLog, ["done.then(console.log)", 'console\n  .log("x")', "console.debug(1)"], ["console.warn(error)", "// console.log(1)", "logger.log(1)"]],
    [
      "a hex colour",
      hexColour,
      ['<path fill="#fade00" />', '<p className="text-[#abc]" />', "const css = `color: #fff; width: ${w}px`"],
      ['<path fill="url(#fade)" />', '<a href="#add" />', '<use href={on ? "#add" : "#dad"} />', 'root.querySelector("#face")', "this.#add()", '"&#123;"', "// was #fff"],
    ],
    [
      "a physical side",
      physicalSide,
      ['"left-full"', '"ml-(--gap)"', '"float-left"', '"md:-ml-2"', '"scroll-pr-4"', '"rounded-tl-lg"', '"border-l-2"', '"right-[3px]"'],
      ['"start-full ms-(--gap) float-start"', '"left-1/2 -translate-x-1/2"', '"right-click"', '"pl-PL"', "const mid = left-1"],
    ],
    [
      "an Enter that may be confirming a candidate",
      unguardedEnter,
      [
        field('onKeyDown={(e) => e.key === "Enter" && submit()}'),
        field('onKeyDown={(e) => { if (e.key !== "Enter" || e.shiftKey) return; submit(); }}'),
        field('onKeyDown={(e) => { switch (e.key) { case "Escape": return close(); case "Enter": submit(); } }}'),
        field('onKeyDown={({ key }) => ["Enter", "Tab"].includes(key) && submit()}'),
        field('onKeyUp={(e) => e.key === "Enter" && submit()}'),
        field('onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && submit()}'),
        field('onKeyDown={(e) => { if (e.key === "Enter") { if (e.metaKey) save(); else submit(); } }}'),
        `const onEnter = (e: KeyboardEvent) => { if (busy) return; if (e.key === "Enter") submit(); }; ${field("onKeyDown={busy ? undefined : onEnter}")}`,
        `function onEnter(e: KeyboardEvent) { if (e.key === "Enter") submit(); } ${field("onKeyDown={(e) => onEnter(e)}")}`,
        `const onEnter = useCallback((e) => { if (e.key === "Enter") submit(); }, []); ${field("onKeyDown={onEnter}")}`,
      ],
      [
        field('onKeyDown={(e) => { if (e.nativeEvent.isComposing || e.keyCode === 229) return; if (e.key === "Enter") submit(); }}'),
        field('onKeyDown={(e) => e.key === "Enter" && e.keyCode !== 229 && submit()}'),
        `import { isTyping } from "@/lib/dom"; ${field('onKeyDown={(e) => { if (isTyping(null, e.nativeEvent)) return; if (e.key === "Enter") submit(); }}')}`,
        '<textarea onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") submit(); }} />',
        field('onKeyDown={(e) => { if (e.key === "Enter" && e.metaKey) submit(); }}'),
        field('onKeyDown={(e) => { if (!(e.ctrlKey || e.metaKey)) return; if (e.key === "Enter") submit(); }}'),
        field('onKeyDown={(e) => { const mod = e.ctrlKey || e.metaKey; if (e.key === "Enter") { if (mod) submit(); } }}'),
        field('onKeyDown={(e) => { touch(); if (e.key === "Escape") close(); }}'),
        field('onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}'),
        '<div onKeyDown={(e) => e.key === "Enter" && open()} />',
      ],
    ],
    [
      "a copy of errorMessage",
      errorMessageCopy,
      ["function text(e: unknown) { return e instanceof Error\n  ? e.message\n  : String(e); }", "const text = (e: unknown) => (e instanceof Error ? e.message : String(e))"],
      ["function text(e: unknown) { if (isGone(e)) return gone; return e instanceof Error ? e.message : String(e); }"],
    ],
  ];
  it.each(CASES)("%s", (_, find, breaks, fine) => {
    const finds = (snippet: string) => find(parse("snippet.tsx", snippet)).length;
    expect(breaks.filter((snippet) => finds(snippet) !== 1), "These break the rule, once each.").toEqual([]);
    expect(fine.filter((snippet) => finds(snippet) !== 0), "These are fine.").toEqual([]);
  });

  it("a citation", () => {
    const docs = { "/DESIGN.md": "## Layout\n### Shadow Vocabulary\n### Inputs / Fields\n### Don't:", "/docs/adr/0004-plugins.md": "# Plugins" };
    const missing = (comment: string) => missingCitations(comment, docs);
    const fine = ["DESIGN.md › Layout and the Engine's own minimum.", "DESIGN.md › Inputs", "DESIGN.md › Shadow\n * Vocabulary", "DESIGN.md › Don't", "docs/adr/0004-plugins.md", "ADR 0004", "Android ADR-0009", "radius.md"];
    expect(fine.flatMap(missing)).toEqual([]);
    const broken = ["REDESIGN.md §4", "DESIGN.md › Layouts", "DESIGN.md › Colour", "sidebars.md › Desktop", "docs/gone.md", "ADR 0009"];
    expect(broken.filter((comment) => missing(comment).length !== 1)).toEqual([]);
  });
});

describe("what the app never does", () => {
  const NEVER: [what: string, find: Find, instead: string][] = [
    ["window.confirm, alert or prompt", nativeDialog, "Ask with confirm({ ... }) from components/confirm.tsx, and tell with a toast."],
    ['type="number"', numberInput, "Use NumberField from components/ui.tsx: it has Anki's steppers and no native spin arrows (DESIGN.md › Inputs)."],
    ["console.log", consoleLog, "Delete it. A failure worth a trace goes to console.warn or console.error."],
  ];
  it.each(NEVER)("%s", (_, find, instead) => {
    expect(compare(find), instead).toEqual([]);
  });

  /** Files that hold literal colours, and why they are not roles. */
  const COLOURS: Record<string, string> = {
    "lib/themes.ts": "the card page and the Theme swatches need values; checked against app.css below",
    "components/editor/EditorToolbar.tsx": "text and highlight colours the person picks",
    "components/editor/paste.ts": "white behind a pasted picture that becomes a JPEG",
    "screens/image-occlusion/MaskEditor.tsx": "mask fills the person picks",
    "screens/image-occlusion/shapes.ts": "Anki's own mask colours, saved in the Note",
  };
  it("a hex colour outside the palettes", () => {
    expect(
      compare((source) => (source.file in COLOURS ? [] : hexColour(source))),
      "Use a role from src/styles/app.css, such as text-ink-2 or var(--accent), so all ten Themes and Dark apply (DESIGN.md › Colors). A palette the person picks from goes in COLOURS with its reason.",
    ).toEqual([]);
    expect(Object.keys(COLOURS).filter((file) => !sources[file] || !hexColour(sources[file]).length), "These hold no hex colour now: delete them from COLOURS.").toEqual([]);
  });
});

describe("what is left to clean up, by file", () => {
  it("a text size outside the scale", () => {
    expect(
      compare(inStrings(/\btext-\[[\d.]+px\]/g), {
        "App.tsx": 1,
        "components/editor/AudioRecorder.tsx": 3,
        "components/editor/EditorToolbar.tsx": 3,
        "screens/Decks.tsx": 1, // the Inspector's Deck name, which DESIGN.md keeps off the scale
        "screens/card-info/CardInfoDialog.tsx": 7,
        "screens/card-info/ForgettingCurve.tsx": 3,
        "screens/change-notetype/ChangeNotetype.tsx": 11,
        "screens/deck-options/DeckOptions.tsx": 10,
        "screens/deck-options/FsrsSection.tsx": 2,
        "screens/deck-options/Simulator.tsx": 7,
        "screens/deck-options/controls.tsx": 8,
        "screens/deck-options/sections.tsx": 2,
        "screens/filtered/CustomStudyDialog.tsx": 8,
        "screens/filtered/FilteredDeckDialog.tsx": 10,
        "screens/image-occlusion/MaskEditor.tsx": 5,
        "screens/image-occlusion/index.tsx": 4,
        "screens/import-csv/ImportLog.tsx": 6,
        "screens/import-csv/PackageImport.tsx": 6,
        "screens/import-csv/index.tsx": 9,
        "screens/notetypes/CardsTab.tsx": 9,
        "screens/notetypes/Editor.tsx": 4,
        "screens/notetypes/FieldsTab.tsx": 5,
        "screens/notetypes/List.tsx": 11,
        "screens/notetypes/TemplatePreview.tsx": 2,
        "screens/notetypes/dialogs.tsx": 6,
      }),
      "Use the scale: text-micro 11, caption 12, control 13, body 14, title 15, heading 18, headline 22, display 28 (DESIGN.md › Hierarchy).",
    ).toEqual([]);
  });

  it("a physical side", () => {
    expect(
      compare(physicalSide, {
        "lib/pointer-drag.ts": 1, // placed from the window's corner
        "screens/browse/Browse.tsx": 2, // a divider's grip, the same on both sides
        "screens/browse/Preview.tsx": 1,
        "screens/browse/Table.tsx": 3, // one is the grip that resizes a column
        "screens/card-info/CardInfoDialog.tsx": 12,
        "screens/card-info/ForgettingCurve.tsx": 1,
        "screens/change-notetype/ChangeNotetype.tsx": 2,
        "screens/deck-options/DeckOptions.tsx": 5,
        "screens/deck-options/controls.tsx": 5,
        "screens/deck-options/sections.tsx": 2,
        "screens/filtered/CustomStudyDialog.tsx": 1,
        "screens/import-csv/ImportLog.tsx": 2,
        "screens/import-csv/index.tsx": 2,
        "screens/notetypes/CardsTab.tsx": 8,
        "screens/notetypes/Editor.tsx": 2,
        "screens/notetypes/FieldsTab.tsx": 3,
        "screens/notetypes/List.tsx": 3,
        "screens/notetypes/TemplatePreview.tsx": 1,
        "screens/stats/Chart.tsx": 2,
        "screens/stats/sections.tsx": 8,
      }),
      "Write the side the text starts or ends on: ms, me, ps, pe, text-start, float-start, border-s, border-e, rounded-s, rounded-e, start, end.",
    ).toEqual([]);
  });

  it("an Enter on a text field that may be confirming a candidate", () => {
    expect(
      compare(unguardedEnter, {
        "components/editor/MathjaxPopover.tsx": 1,
        "components/editor/TagEditor.tsx": 1,
        "components/ui.tsx": 2,
        "screens/browse/dialogs.tsx": 8,
        "screens/deck-options/DeckOptions.tsx": 1,
        "screens/deck-options/controls.tsx": 1,
        "screens/decks/MoveDeckDialog.tsx": 1,
        "screens/notetypes/List.tsx": 1,
        "screens/notetypes/dialogs.tsx": 1,
        "screens/preferences/AnkiConnectSection.tsx": 1,
        "screens/preferences/index.tsx": 1,
        "shell/ProfileChooser.tsx": 1,
      }),
      "Start the handler with `if (e.nativeEvent.isComposing || e.keyCode === 229) return;`, as shell/StudyDeck.tsx does, or typing Chinese or Japanese submits half a word.",
    ).toEqual([]);
  });

  it("a focus ring written by hand", () => {
    expect(
      compare(inStrings(/\bfocus(?:-visible|-within)?(?:\/\w+)?:(?:shadow-\[|ring-)[^\s"'`]*/g), {
        "screens/deck-options/FsrsSection.tsx": 1,
        "screens/deck-options/Simulator.tsx": 3,
        "screens/deck-options/controls.tsx": 1,
        "screens/deck-options/sections.tsx": 2,
        "screens/filtered/CustomStudyDialog.tsx": 2,
        "screens/image-occlusion/MaskEditor.tsx": 5,
        "screens/notetypes/CodeEditor.tsx": 1,
        "screens/notetypes/List.tsx": 1,
        "screens/notetypes/dialogs.tsx": 2,
      }),
      "Use shadow-ring, shadow-ring-inset inside a row, or shadow-ring-danger (DESIGN.md › Shadow Vocabulary).",
    ).toEqual([]);
  });

  it("a copy of errorMessage", () => {
    expect(
      compare(errorMessageCopy, {
        "lib/dom.ts": 1, // errorMessage itself
        "lib/updates.ts": 1,
        "screens/add/AddScreen.tsx": 1,
        "screens/browse/Browse.tsx": 1,
        "screens/browse/actions.tsx": 1,
        "screens/change-notetype/ChangeNotetype.tsx": 1,
        "screens/filtered/FilteredDeckDialog.tsx": 1,
        "screens/import-csv/index.tsx": 1,
        "screens/notetypes/CardsTab.tsx": 1,
        "screens/notetypes/Editor.tsx": 1,
        "screens/notetypes/List.tsx": 1,
        "screens/plugins/PluginsScreen.tsx": 1,
        "screens/study/useStudyCommands.ts": 1,
        "shell/Backups.tsx": 1,
        "shell/Tools.tsx": 1,
        "shell/undo.ts": 1,
      }),
      "Import errorMessage from lib/dom.ts. A function that adds its own cases is no copy.",
    ).toEqual([]);
  });
});

describe("layers", () => {
  /** What lib still takes from above. Move the shared part down into lib, then delete its line. */
  const UPWARD = [
    "lib/import.ts imports components/confirm",
    "lib/import.ts imports screens/import-csv/PackageImport",
    "lib/plugins/commands.ts imports screens/browse/keys",
    "lib/plugins/commands.ts imports screens/study/keys",
    "lib/plugins/commands.ts imports shell/shortcuts",
    "lib/plugins/host.ts imports shell/window-bridge",
    "lib/plugins/injection.ts imports components/CardFrame",
    "lib/replace-collection.ts imports components/confirm",
  ];

  function imports(layer: string, above: RegExp): string[] {
    return Object.values(sources)
      .filter(({ file }) => file.startsWith(`${layer}/`))
      .flatMap(({ file, code }) =>
        [...code.matchAll(/\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g)]
          .map(([, spec]) => importPath(spec, file))
          .filter((module) => above.test(module))
          .map((module) => `${file} imports ${module}`),
      )
      .sort();
  }

  it("lib imports nothing above it", () => {
    expect(
      imports("lib", /^(?:components|screens|shell|App$|main$)/),
      "lib is state and logic without interface. A line with + is new: pass the value in, or move the shared part into lib. A line with - is gone: delete it from UPWARD.",
    ).toEqual(UPWARD);
  });

  it("components import no shell or screens", () => {
    expect(imports("components", /^(?:screens|shell|App$|main$)/), "A shared control takes what it needs as props, or from lib.").toEqual([]);
  });
});

// The tables themselves, where the app gets a function that looks a string up.
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<object>()), makeStrings: (tables: unknown) => tables }));

describe("what is written in more than one place agrees", () => {
  const raw = import.meta.glob<string>(["/package.json", "/package-lock.json", "/src-tauri/tauri.conf.json", "/src-tauri/Cargo.{toml,lock}", "/src/styles/app.css"], {
    query: "?raw",
    import: "default",
    eager: true,
  });

  it("every string in English, Chinese and Japanese", () => {
    type Tables = Record<"en" | "zh" | "ja", Record<string, string>>;
    const modules = import.meta.glob<Record<string, Tables>>(["/src/lib/strings.ts", "/src/lib/strings/*.ts", "!/src/lib/strings/*.test.ts"], { eager: true });
    const gaps = Object.entries(modules).flatMap(([path, module]) => {
      const tables = Object.values(module).filter((value) => value.en && value.zh && value.ja);
      expect(tables.length, `no strings found in ${path}`).toBeGreaterThan(0);
      return tables.flatMap(({ en, ...others }) =>
        Object.entries(others).flatMap(([lang, table]) => [
          ...Object.keys(en).filter((key) => !Object.hasOwn(table, key)).map((key) => `${path.slice(1)}: ${key} is missing in ${lang}`),
          ...Object.keys(table).filter((key) => !Object.hasOwn(en, key)).map((key) => `${path.slice(1)}: ${key} is in ${lang} but not in en`),
        ]),
      );
    });
    expect(gaps, "Write the string in all three languages; a gap shows English to Chinese and Japanese readers.").toEqual([]);
  });

  it("the Themes in lib/themes.ts and app.css", () => {
    const css = raw["/src/styles/app.css"];
    /** The hex tokens of the first rule with this selector. */
    const tokens = (selector: string) => {
      const start = css.indexOf(`\n${selector} {`);
      expect(start, `no rule ${selector} in app.css`).toBeGreaterThan(-1);
      return Object.fromEntries([...css.slice(start, css.indexOf("}", start)).matchAll(/--([\w-]+): (#\w+);/g)].map(([, name, hex]) => [name, hex.toUpperCase()]));
    };
    const [light, dark, black] = [":root", ":root.dark", ':root[data-appearance="black"]'].map(tokens);
    const advice = "The card page and Settings read lib/themes.ts, everything else reads app.css: change both. Expected is app.css.";
    expect(appearanceTokens, advice).toEqual({
      light: { canvas: light["canvas-light"], ink: light.ink, onAccent: light["on-accent"] },
      dark: { canvas: light["canvas-dark"], ink: dark.ink, onAccent: dark["on-accent"] },
      black: { canvas: black.canvas, ink: black.ink ?? dark.ink, onAccent: black["on-accent"] ?? dark["on-accent"] },
    });
    const inCss = [...css.matchAll(/^:root\[data-theme="(\w+)"\]/gm)].flatMap(([selector, id]) => Object.entries(tokens(selector)).map(([name, hex]) => `${id} ${name} ${hex}`));
    const inCode = Object.entries(themes).flatMap(([id, theme]) =>
      Object.entries({ "accent-light": theme.light, "accent-dark": theme.dark, "canvas-light": theme.lightCanvas, "canvas-dark": theme.darkCanvas })
        .filter(([, hex]) => hex)
        .map(([name, hex]) => `${id} ${name} ${hex}`),
    );
    expect(inCode, advice).toEqual(inCss);
  });

  it("the version", () => {
    const { version } = JSON.parse(raw["/package.json"]);
    const lock = JSON.parse(raw["/package-lock.json"]);
    const versions = {
      "package-lock.json": lock.version,
      'package-lock.json, packages[""]': lock.packages[""].version,
      "src-tauri/tauri.conf.json": JSON.parse(raw["/src-tauri/tauri.conf.json"]).version,
      "src-tauri/Cargo.toml": raw["/src-tauri/Cargo.toml"].match(/^\[package\]\nname = "hayaki"\nversion = "(.+)"/m)?.[1],
      "src-tauri/Cargo.lock": raw["/src-tauri/Cargo.lock"].match(/^name = "hayaki"\nversion = "(.+)"/m)?.[1],
    };
    expect(versions, "A release sets the version in package.json and in all of these.").toEqual(Object.fromEntries(Object.keys(versions).map((file) => [file, version])));
  });

  it("a document a comment cites, and its heading", () => {
    const docs = import.meta.glob<string>(["/*.md", "/docs/**/*.md"], { query: "?raw", import: "default", eager: true });
    const citing = import.meta.glob<string>(
      [
        "/src/**/*.{ts,tsx,css}",
        "!/src/lib/anki/generated/**",
        "!/src/lib/anki/proto/**",
        "/src-tauri/*.{rs,toml}",
        "/src-tauri/{src,codegen,examples}/**/*.rs",
        "/src-tauri/{card,plugin-sdk,capabilities}/*.{js,css,html,json}",
        "/scripts/*.mjs",
        "/vite.config.ts",
      ],
      { query: "?raw", import: "default", eager: true },
    );
    const missing = Object.entries(citing).flatMap(([path, text]) =>
      missingCitations(/\.(?:tsx?|m?js)$/.test(path) ? parse(path, text).comments : text, docs).map((citation) => `${path.slice(1)}: ${citation}`),
    );
    expect(missing, "Nobody can look these up. Cite a document in this repository, by a heading as it is written there (DESIGN.md › Layout, ADR 0004), or say it in the comment itself.").toEqual([]);
  });
});
