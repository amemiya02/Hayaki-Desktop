// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Segmented, Switch } from "@/components/ui";
import { themeOrder } from "@/lib/themes";

/**
 * A Segmented control and a Switch say what is chosen by colour alone, so the
 * colours they are drawn with are measured in every Theme and Appearance:
 * the classes from the controls, the values from app.css.
 */
const { "/src/styles/app.css": css } = import.meta.glob<string>("/src/styles/app.css", { query: "?raw", import: "default", eager: true });

type Tokens = Record<string, string>;

/** The hex tokens of the rule with this selector. */
function tokens(selector: string): Tokens {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, `no rule ${selector} in app.css`).toBeGreaterThan(-1);
  return Object.fromEntries([...css.slice(start, css.indexOf("}", start)).matchAll(/--([\w-]+): (#\w{6});/g)].map(([, name, hex]) => [name, hex]));
}

const light = tokens(":root");
const dark = { ...light, ...tokens(":root.dark") };
const black = { ...dark, ...tokens(':root[data-appearance="black"]') };

const LOOKS = themeOrder.flatMap((theme) => {
  const own = tokens(`:root[data-theme="${theme}"]`);
  return [
    { theme, appearance: "Light", colors: { ...light, accent: own["accent-light"] } as Tokens },
    { theme, appearance: "Dark", colors: { ...dark, accent: own["accent-dark"] } as Tokens },
    { theme, appearance: "Black", colors: { ...black, accent: own["accent-dark"] } as Tokens },
  ];
});

/** WCAG relative luminance. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast, above 1 when `front` is the lighter and below 1 when it is the darker. */
const lift = (front: string, back: string) => (luminance(front) + 0.05) / (luminance(back) + 0.05);
const contrast = (a: string, b: string) => Math.max(lift(a, b), lift(b, a));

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
    expect(lift(colors[thumb], colors[track]), `${thumb} on ${track}`).toBeGreaterThanOrEqual(appearance === "Light" ? 1.15 : 1.5);
    expect(contrast(colors.ink, colors[thumb]), `ink on ${thumb}`).toBeGreaterThanOrEqual(7);
    expect(contrast(colors["ink-2"], colors[track]), `ink-2 on ${track}`).toBeGreaterThanOrEqual(4.5);
  });

  it("a Switch's knob stands on its track, on and off", () => {
    const [on, knobOn] = switched(true);
    expect(contrast(colors[knobOn], colors[on]), `${knobOn} on ${on}`).toBeGreaterThanOrEqual(4.5);
    const [off, knobOff] = switched(false);
    expect(contrast(colors[knobOff], colors[off]), `${knobOff} on ${off}`).toBeGreaterThanOrEqual(1.5);
  });
});
