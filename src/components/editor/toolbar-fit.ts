// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Room for the 8px gap between two groups, and for the "…" button that holds what does not fit. */
export const DIVIDER = 8;
export const MORE = 28;

/**
 * How many of the tools in `order`, the most needed first, fit on one row of
 * `room` pixels. `groups` says which tools stand together: a group with none
 * on the row takes no divider.
 */
export function toolsThatFit<T extends string>(groups: readonly (readonly T[])[], order: readonly T[], widths: Record<T, number>, room: number): number {
  const needs = (count: number) => {
    const shown = new Set(order.slice(0, count));
    const parts = groups.filter((group) => group.some((tool) => shown.has(tool))).length;
    return [...shown].reduce((sum, tool) => sum + widths[tool], 0) + DIVIDER * Math.max(0, parts - 1);
  };
  if (needs(order.length) <= room) return order.length;
  let count = 0;
  while (count < order.length - 1 && needs(count + 1) + MORE <= room) count++;
  return count;
}
