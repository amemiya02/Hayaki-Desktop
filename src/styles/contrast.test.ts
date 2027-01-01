// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Segmented, Switch } from "@/components/ui";
import { themeOrder } from "@/lib/themes";

/**
 * The colours are measured as they are drawn, in every Theme and Appearance:
 * the values from app.css, mixed as the browser mixes them, and for a
 * Segmented control and a Switch, which say what is chosen by colour alone,
 * the classes from the controls.
 */
const { "/src/styles/app.css": css } = import.meta.glob<string>("/src/styles/app.css", { query: "?raw", import: "default", eager: true });

type Tokens = Record<string, string>;
/** Red, green, blue and alpha, 0 to 1. */
type Colour = [number, number, number, number];

/** Every token of the rules with this selector, as written. */
function tokens(selector: string): Tokens {
  const rules = css.split(`\n${selector} {`).slice(1);
  expect(rules.length, `no rule ${selector} in app.css`).toBeGreaterThan(0);
  return Object.fromEntries(rules.flatMap((rule) => [...rule.slice(0, rule.indexOf("}")).matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value])));
}

const light = tokens(":root");
const dark = { ...light, ...tokens(":root.dark") };
const black = { ...dark, ...tokens(':root[data-appearance="black"]') };

const LOOKS = themeOrder.flatMap((theme) => {
  const own = tokens(`:root[data-theme="${theme}"]`);
  const inDark = { ...own, ...tokens(`:root.dark[data-theme="${theme}"]`) };
  return [
    { theme, appearance: "Light", colors: { ...light, ...own } },
    { theme, appearance: "Dark", colors: { ...dark, ...inDark } },
    { theme, appearance: "Black", colors: { ...black, ...inDark } },
  ];
});

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const times = (matrix: number[][], [x, y, z]: number[]) => matrix.map(([a, b, c]) => a * x + b * y + c * z);

/** sRGB to OKLab and back (Björn Ottosson's matrices, which CSS Color 4 uses). */
function toOklab(rgb: number[]): number[] {
  const lms = times([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], rgb.map(toLinear));
  return times([[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]], lms.map(Math.cbrt));
}
function fromOklab(lab: number[]): number[] {
  const lms = times([[1, 0.3963377774, 0.2158037573], [1, -0.1055613458, -0.0638541728], [1, -0.0894841775, -1.291485548]], lab).map((c) => c ** 3);
  return times([[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965], [-0.0041960863, -0.7034186147, 1.707614701]], lms).map((c) => toGamma(Math.min(1, Math.max(0, c))));
}

/** The arguments of a CSS function, split at its own commas. */
function splitArguments(text: string): string[] {
  let depth = 0;
  return [...text].reduce<string[]>((parts, c) => {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) parts.push("");
    else parts[parts.length - 1] += c;
    return parts;
  }, [""]).map((part) => part.trim());
}

/** What a colour in app.css comes out as: a hex, a name, rgb(), var() or color-mix(). */
function resolve(value: string, colors: Tokens): Colour {
  const text = value.trim();
  const variable = text.match(/^var\(--([\w-]+)\)$/);
  if (variable) {
    expect(colors[variable[1]], `no token --${variable[1]}`).toBeDefined();
    return resolve(colors[variable[1]], colors);
  }
  if (/^#\w{6}$/.test(text)) return [...([1, 3, 5].map((at) => Number.parseInt(text.slice(at, at + 2), 16) / 255) as [number, number, number]), 1];
  if (text === "white") return [1, 1, 1, 1];
  if (text === "black") return [0, 0, 0, 1];
  if (text === "transparent") return [0, 0, 0, 0];
  const plain = text.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/);
  if (plain) return [Number(plain[1]) / 255, Number(plain[2]) / 255, Number(plain[3]) / 255, Number(plain[4])];
  const mix = text.match(/^color-mix\((.+)\)$/s);
  if (!mix) throw new Error(`What colour is ${text}?`);
  const [space, first, back] = splitArguments(mix[1]);
  const at = first.lastIndexOf(" ");
  const strength = first.slice(at + 1).match(/^var\(--([\w-]+)\)$/);
  const share = Number.parseFloat(strength ? colors[strength[1]] : first.slice(at + 1)) / 100;
  const [to, from] = space === "in oklab" ? [toOklab, fromOklab] : [(c: number[]) => c, (c: number[]) => c];
  const [a, b] = [resolve(first.slice(0, at), colors), resolve(back, colors)];
  const alpha = a[3] * share + b[3] * (1 - share);
  const [la, lb] = [to(a.slice(0, 3)), to(b.slice(0, 3))];
  const mixed = from(la.map((c, i) => (c * a[3] * share + lb[i] * b[3] * (1 - share)) / alpha));
  return [mixed[0], mixed[1], mixed[2], alpha];
}

/** WCAG relative luminance. */
const luminance = ([r, g, b]: Colour) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

/** WCAG contrast of two colours of app.css, above 1 when `front` is the lighter and below 1 when it is the darker. */
function lift(front: string, back: string, colors: Tokens): number {
  const [f, b] = [front, back].map((value) => {
    const colour = resolve(value, colors);
    expect(colour[3], `${value} is see-through, so it has no contrast of its own`).toBe(1);
    return luminance(colour) + 0.05;
  });
  return f / b;
}
const contrast = (a: string, b: string, colors: Tokens) => Math.max(lift(a, b, colors), lift(b, a, colors));

/** The colour roles a control's markup names, outermost first. */
const roles = (kind: "bg" | "text", markup: string) => [...markup.matchAll(new RegExp(`(?<=[\\s"])${kind}-((?:on-|line-|surface-)?[a-z]+(?:-\\d)?)(?=[\\s"])`, "g"))].map(([, role]) => role);

const segmented = renderToStaticMarkup(
  createElement(Segmented<"a" | "b">, { label: "", value: "a", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], onChange: () => undefined }),
);
const switched = (checked: boolean) => roles("bg", renderToStaticMarkup(createElement(Switch, { label: "", checked, onChange: () => undefined })));

describe.each(LOOKS)("$appearance, $theme", ({ appearance, colors }) => {
  it("the chosen segment stands on its track, and its label on it", () => {
    const [track, thumb] = roles("bg", segmented);
    // White on pale grey in Light, as the system's own is, where the shadow draws the edge.
    expect(lift(`var(--${thumb})`, `var(--${track})`, colors), `${thumb} on ${track}`).toBeGreaterThanOrEqual(appearance === "Light" ? 1.15 : 1.5);
    expect(contrast("var(--ink)", `var(--${thumb})`, colors), `ink on ${thumb}`).toBeGreaterThanOrEqual(7);
    expect(contrast("var(--ink-2)", `var(--${track})`, colors), `ink-2 on ${track}`).toBeGreaterThanOrEqual(4.5);
  });

  it("a Switch's knob stands on its track, on and off", () => {
    const [on, knobOn] = switched(true);
    expect(contrast(`var(--${knobOn})`, `var(--${on})`, colors), `${knobOn} on ${on}`).toBeGreaterThanOrEqual(4.5);
    const [off, knobOff] = switched(false);
    expect(contrast(`var(--${knobOff})`, `var(--${off})`, colors), `${knobOff} on ${off}`).toBeGreaterThanOrEqual(1.5);
  });

  it("words on a filled button stay legible while it is hovered and pressed", () => {
    for (const fill of ["accent", "accent-hover", "accent-press"]) expect(contrast("var(--on-accent)", `var(--${fill})`, colors), `on-accent on ${fill}`).toBeGreaterThanOrEqual(4.5);
    for (const fill of ["danger", "danger-hover", "danger-press"]) expect(contrast("var(--on-danger)", `var(--${fill})`, colors), `on-danger on ${fill}`).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["accent", "danger"])("a button filled with %s is seen to answer the pointer, and then a press", (fill) => {
    const [rest, hover, press] = ["", "-hover", "-press"].map((state) => 100 * toOklab(resolve(`var(--${fill}${state})`, colors).slice(0, 3))[0]);
    expect(Math.abs(hover - rest), "hover from rest, in steps of lightness").toBeGreaterThanOrEqual(4);
    expect(Math.abs(press - hover), "press from hover").toBeGreaterThanOrEqual(5);
    expect(Math.abs(press - rest), "press from rest, as by Space").toBeGreaterThanOrEqual(2.5);
  });

  it("the calendar's steps stand apart, from each other and from an empty day", () => {
    const inLight = appearance === "Light";
    expect(contrast("var(--heat-1)", "var(--surface-3)", colors), "heat-1 on surface-3").toBeGreaterThanOrEqual(inLight ? 1.5 : 1.8);
    for (const step of [2, 3, 4]) {
      // The busier day is the darker one in Light, the lighter one in Dark.
      const [front, back] = inLight ? [step - 1, step] : [step, step - 1];
      expect(lift(`var(--heat-${front})`, `var(--heat-${back})`, colors), `heat-${step} beside heat-${step - 1}`).toBeGreaterThanOrEqual(inLight ? 1.5 : 1.55);
    }
  });
});

// These have nothing of the Theme in them.
describe.each(LOOKS.filter(({ theme }) => theme === "hayaki"))("$appearance", ({ colors }) => {
  it("the highlighted row stands out of its menu, and its words out of it", () => {
    expect(contrast("var(--highlight)", "var(--raised)", colors), "highlight on raised").toBeGreaterThanOrEqual(1.2);
    expect(contrast("var(--ink)", "var(--highlight)", colors), "ink").toBeGreaterThanOrEqual(7);
    expect(contrast("var(--ink-2)", "var(--highlight)", colors), "ink-2, a shortcut").toBeGreaterThanOrEqual(4.5);
    expect(contrast("var(--danger)", "var(--highlight)", colors), "danger").toBeGreaterThanOrEqual(4.5);
  });

  it.each(["again", "hard", "good", "easy"])("the answer %s on its button", (answer) => {
    const [signal, fill] = [`var(--answer-${answer})`, `var(--answer-${answer}-fill)`];
    const pressedBy = (strength: string) => `color-mix(in srgb, ${signal} var(--answer-${strength}), ${fill})`;
    expect(contrast(signal, fill, colors), "at rest").toBeGreaterThanOrEqual(5.4);
    expect(contrast(signal, pressedBy("hover"), colors), "hovered").toBeGreaterThanOrEqual(4.9);
    expect(contrast(signal, pressedBy("press"), colors), "pressed").toBeGreaterThanOrEqual(4.6);
    // The interval is ink-2; the key is ink-3 and turns ink-2 with the first touch.
    expect(contrast("var(--ink-2)", pressedBy("press"), colors), "ink-2, pressed").toBeGreaterThanOrEqual(4.5);
    expect(contrast("var(--ink-3)", fill, colors), "ink-3, at rest").toBeGreaterThanOrEqual(4.5);
  });
});
