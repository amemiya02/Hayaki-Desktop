// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The gridlines and labels around a chart. The bins and figures inside it are
 * Anki's (`data.ts`, `scale.ts`); nothing here changes them.
 */
import { HOUR, MINUTE, SECOND } from "./format";

/**
 * The smallest round step of at least `least`. A `fine` one may be 3 or 250 as
 * well, for an axis that has to use the gridlines of another.
 */
export type RoundStep = (least: number, fine?: boolean) => number;

const COARSE = [1, 2, 5, 10];
const FINE = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/** Steps for what is counted, so never a part of one. */
export const countStep: RoundStep = (least, fine) => {
  const power = 10 ** Math.max(0, Math.floor(Math.log10(least)));
  return (fine ? FINE : COARSE).map((n) => n * power).find((step) => step >= least && Number.isInteger(step))!;
};

const CLOCK = [SECOND, MINUTE].flatMap((unit) => [1, 2, 5, 10, 15, 30].map((n) => n * unit * 1000));

/** Steps for milliseconds: the ones a clock has, then whole hours. */
export const timeStep: RoundStep = (least, fine) =>
  CLOCK.find((step) => step >= least) ?? countStep(least / (HOUR * 1000), fine) * HOUR * 1000;

export const LABEL_SIZE = 11;
const LABEL_GAP = 12;

let ruler: CanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();

/** How wide an axis label is drawn. Every digit counts as a 0, since the figures are tabular. */
export function labelWidth(label: string): number {
  const text = label.replace(/\d/g, "0");
  // Tests have no canvas: about what a character takes.
  if (typeof document === "undefined") return text.length * 6.4;
  let width = widths.get(text);
  if (width === undefined) {
    ruler ??= document.createElement("canvas").getContext("2d")!;
    ruler.font = `${LABEL_SIZE}px ${getComputedStyle(document.body).fontFamily}`;
    width = Math.ceil(ruler.measureText(text).width);
    widths.set(text, width);
  }
  return width;
}

export interface AxisLabel {
  /** The label's middle. */
  at: number;
  text: string;
}

/** Labels kept between `min` and `max`: the two ends first, then those between them that have room. */
export function placeLabels(labels: AxisLabel[], min: number, max: number): AxisLabel[] {
  const placed: (AxisLabel & { half: number })[] = [];
  for (const { at, text } of [...labels.slice(0, 1), ...labels.slice(-1), ...labels.slice(1, -1)]) {
    const half = labelWidth(text) / 2;
    const middle = Math.max(min + half, Math.min(max - half, at));
    if (placed.every((other) => Math.abs(other.at - middle) >= other.half + half + LABEL_GAP)) placed.push({ at: middle, text, half });
  }
  return placed;
}
