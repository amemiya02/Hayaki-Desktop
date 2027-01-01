// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

// The ten Hayaki Themes, shared with Hayaki for iOS and Android. Source of
// truth: Hayaki-iOS Packages/HayakiAppearance/Sources/HayakiAppearance/Theme.swift.
// Re-banded in the Ink & Signal redesign:
// a deep ink of each hue in Light, a tinted paper in Dark; Black reuses Dark.

export type ThemeId =
  | "hayaki"
  | "sakura"
  | "matcha"
  | "ocean"
  | "indigo"
  | "wisteria"
  | "amber"
  | "sumi"
  | "paper"
  | "midnight";

export type Appearance = "system" | "light" | "dark" | "black";
export type ResolvedAppearance = "light" | "dark" | "black";

export interface ThemePalette {
  light: string;
  dark: string;
  /** The calendar's four steps in Dark and Black, from few reviews to many. In Light they are mixed from the accent. */
  heatDark: readonly [string, string, string, string];
  lightCanvas?: string;
  darkCanvas?: string;
}

export const themes: Record<ThemeId, ThemePalette> = {
  hayaki: { light: "#2E4266", dark: "#ECEEF2", heatDark: ["#485875", "#6B81A7", "#96ACD2", "#C9D8F3"] },
  sakura: { light: "#80183C", dark: "#FFE8ED", heatDark: ["#873C4F", "#C05A74", "#ED889F", "#FFC6D1"] },
  matcha: { light: "#254713", dark: "#DBF0CE", heatDark: ["#47613B", "#698C59", "#94B785", "#C8E0BE"] },
  ocean: { light: "#015379", dark: "#D4F0FF", heatDark: ["#2F5D7A", "#4988AE", "#77B3D9", "#B6DEF8"] },
  indigo: { light: "#1A2BA8", dark: "#E4EBFF", heatDark: ["#354FA9", "#5075EE", "#87A7FD", "#C7D7FE"] },
  wisteria: { light: "#4E318C", dark: "#ECE7FF", heatDark: ["#5C4A8E", "#856EC9", "#AF9AF5", "#D9D0FE"] },
  amber: { light: "#593701", dark: "#FEEDC9", heatDark: ["#6D5232", "#9D794D", "#C8A479", "#ECD3B6"] },
  sumi: { light: "#4A4A4F", dark: "#E6E6F6", heatDark: ["#58585B", "#808085", "#AAAAAF", "#D7D7DB"] },
  paper: { light: "#5E3401", dark: "#FFEBD4", heatDark: ["#715032", "#A2764D", "#CDA179", "#F0D1B6"], lightCanvas: "#F6F1E7", darkCanvas: "#1E1A15" },
  midnight: { light: "#024F56", dark: "#C2F3F5", heatDark: ["#346065", "#508B92", "#7EB6BD", "#BAE0E4"], lightCanvas: "#EEF3FA", darkCanvas: "#0B1426" },
};

export const themeOrder: ThemeId[] = [
  "hayaki",
  "sakura",
  "matcha",
  "ocean",
  "indigo",
  "wisteria",
  "amber",
  "sumi",
  "paper",
  "midnight",
];

export const themeNames: Record<ThemeId, { en: string; zh: string; ja: string }> = {
  hayaki: { en: "Hayaki", zh: "Hayaki", ja: "Hayaki" },
  sakura: { en: "Sakura", zh: "樱花", ja: "桜" },
  matcha: { en: "Matcha", zh: "抹茶", ja: "抹茶" },
  ocean: { en: "Ocean", zh: "海洋", ja: "海" },
  indigo: { en: "Indigo", zh: "靛蓝", ja: "藍" },
  wisteria: { en: "Wisteria", zh: "紫藤", ja: "藤" },
  amber: { en: "Amber", zh: "琥珀", ja: "琥珀" },
  sumi: { en: "Sumi", zh: "墨", ja: "墨" },
  paper: { en: "Paper", zh: "纸张", ja: "紙" },
  midnight: { en: "Midnight", zh: "午夜", ja: "真夜中" },
};

/**
 * Literal values of the roles that leave the interface: the study canvas and
 * ink handed to the card page, and the Theme swatches in Settings. They mirror
 * `--canvas-*`, `--ink` and `--on-accent` in `src/styles/app.css`.
 */
export const appearanceTokens: Record<ResolvedAppearance, { canvas: string; ink: string; onAccent: string }> = {
  light: { canvas: "#FFFFFF", ink: "#141922", onAccent: "#FFFFFF" },
  dark: { canvas: "#171B22", ink: "#ECEFF4", onAccent: "#172033" },
  black: { canvas: "#000000", ink: "#ECEFF4", onAccent: "#172033" },
};

/** The study canvas, accent and ink for a Theme in a resolved Appearance. */
export function themeColors(theme: ThemeId, resolved: ResolvedAppearance): { canvas: string; accent: string; ink: string; onAccent: string } {
  const palette = themes[theme];
  const base = appearanceTokens[resolved];
  const canvas =
    resolved === "black" ? base.canvas : resolved === "dark" ? (palette.darkCanvas ?? base.canvas) : (palette.lightCanvas ?? base.canvas);
  return { canvas, accent: resolved === "light" ? palette.light : palette.dark, ink: base.ink, onAccent: base.onAccent };
}
