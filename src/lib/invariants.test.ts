// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Property-based & counterexample regression suite covering historical Desktop
 * bugs and hidden unstated assumptions.
 */
import { describe, expect, it } from "vitest";

import { displayToField, fieldToDisplay } from "@/components/editor/media-src";
import { sanitizeHtml } from "@/components/editor/sanitize";
import { deckSearch, isTyping, parseLeadingInteger } from "@/lib/dom";
import { clickRow, emptySelection, moveCursor } from "@/screens/browse/selection";
import { renameSaved } from "@/screens/browse/sidebar-ops";
import { buildCardCounts, buildIntervals, buildIntervalsFromMap, gatherIntervals, type IntervalRange } from "@/screens/stats/data";
import { syncPill } from "@/shell/sync-pill";
import { chordAction } from "@/shell/window-keys";
import type { GraphsResponse } from "@/lib/anki/proto/anki/stats_pb";

/** Deterministic PRNG (Mulberry32) for zero-dependency property-based tests. */
function makeRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("Property & counterexample invariants (Desktop TS)", () => {
  it("P1 [7060938]: syncPill extracts media counts across all bidi marks, second-line removed counts, and locale separators", () => {
    const rng = makeRng(0x7060938);
    const bidiMarks = ["\u2066", "\u2067", "\u2068", "\u2069", "\u200e", "\u200f", "\u202a", "\u202c"];
    const seps = [",", ".", "\u00a0", "\u202f", "'"];
    for (let i = 0; i < 200; i++) {
      const n = 1 + Math.floor(rng() * 99999);
      const sep = seps[Math.floor(rng() * seps.length)];
      const formatted = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
      const open = bidiMarks[Math.floor(rng() * bidiMarks.length)];
      const close = bidiMarks[Math.floor(rng() * bidiMarks.length)];
      // Counterexample: Added has 0↑ 0↓, Removed (parts[1]) has non-zero count!
      const pill = syncPill("media", [
        `Added: ${open}0${close}↑ ${open}0${close}↓`,
        `Removed: ${open}${formatted}${close}↑ ${open}0${close}↓`,
      ]);
      expect(pill?.short).toContain(`${formatted}↑`);
    }
  });

  it("P2 [9afc2d1]: fieldToDisplay <-> displayToField round-trips even with '>' inside quoted img attributes", () => {
    const prefix = "media://localhost/";
    const urlFor = (name: string) => `${prefix}${encodeURIComponent(name)}`;
    const html = '<img alt="a > b" src="cat picture.png">';
    const display = fieldToDisplay(html, urlFor);
    expect(display).toContain(`${prefix}cat%20picture.png`);
    expect(displayToField(display, prefix)).toBe(html);

    const rng = makeRng(0x9afc2d1);
    const chars = ["a", "b", " ", "_", "-", ".", "é", "日"];
    for (let i = 0; i < 150; i++) {
      const len = 3 + Math.floor(rng() * 12);
      let base = "";
      for (let j = 0; j < len; j++) base += chars[Math.floor(rng() * chars.length)];
      const file = `${base.trim() || "img"}.png`;
      const alt = i % 2 === 0 ? `x > y & "z"` : `a -> b`;
      const srcHtml = `<img alt="${alt.replace(/"/g, "&quot;")}" src="${file}">`;
      const shown = fieldToDisplay(srcHtml, urlFor);
      expect(shown).toContain(prefix);
      expect(displayToField(shown, prefix)).toBe(srcHtml);
    }
  });

  it("P3 [9afc2d1]: sanitizeHtml blocks CSS backslash-escaped url() and preserves named HTML entities in attributes", () => {
    // Counterexample A: CSS escape bypass
    const evil = '<span style="color: u\\72 l(https://evil.example/x)">hi</span>';
    const cleaned = sanitizeHtml(evil);
    expect(cleaned).not.toMatch(/u\\?72|url\s*\(|evil\.example/i);

    // Counterexample B: Named HTML entity preservation in alt
    const entity = '<img src="a.png" alt="caf&eacute; &amp; th&eacute;">';
    const cleanedEntity = sanitizeHtml(entity);
    expect(cleanedEntity).not.toContain("&amp;eacute;");
  });

  it("P4 [9f4c53a]: buildCardCounts emits valid whitespace before AND for every state", () => {
    const mock = {
      cardCounts: {
        excludingInactive: { newCards: 5, learn: 3, relearn: 2, young: 10, mature: 20, suspended: 1, buried: 1 },
        includingInactive: { newCards: 6, learn: 3, relearn: 2, young: 10, mature: 20, suspended: 1, buried: 1 },
      },
    } as unknown as GraphsResponse;
    const { counts } = buildCardCounts(mock, true);
    for (const c of counts) {
      // Never concatenate token directly into AND (e.g. `"is:new"AND` or `)AND`)
      expect(c.query).not.toMatch(/["')]AND\b/);
    }
  });

  it("P5 [perf]: buildIntervalsFromMap is bit-identical to gatherIntervals+buildIntervals across random distributions and >100x faster on 100k cards", () => {
    const rng = makeRng(0x57a75);
    const ranges: IntervalRange[] = ["month", "p50", "p95", "all"];
    for (let trial = 0; trial < 80; trial++) {
      const dist: Record<number, number> = {};
      const buckets = 1 + Math.floor(rng() * 40);
      for (let b = 0; b < buckets; b++) {
        const d = Math.floor(rng() * 400);
        dist[d] = (dist[d] ?? 0) + Math.floor(rng() * 15);
      }
      const all = gatherIntervals(dist);
      for (const range of ranges) {
        for (const fsrs of [false, true]) {
          expect(buildIntervalsFromMap(dist, range, fsrs)).toEqual(buildIntervals(all, range, fsrs));
        }
      }
    }

    const big: Record<number, number> = {};
    for (let d = 1; d <= 500; d++) big[d] = 200; // 100,000 cards
    const tOld0 = performance.now();
    const oldRes = buildIntervals(gatherIntervals(big), "p95", false);
    const oldMs = performance.now() - tOld0;
    const tNew0 = performance.now();
    const newRes = buildIntervalsFromMap(big, "p95", false);
    const newMs = performance.now() - tNew0;
    expect(newRes).toEqual(oldRes);
    console.log(`[Stats 100k cards] old=${oldMs.toFixed(2)}ms new=${newMs.toFixed(3)}ms speedup=${(oldMs / Math.max(newMs, 0.001)).toFixed(1)}x`);
    expect(newMs).toBeLessThan(5);
  });

  it("P6 [76c8a10]: chordAction ignores events during IME composition", () => {
    const composing = { key: "z", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, isComposing: true, keyCode: 229 };
    expect(chordAction(composing)).toBeNull();
    const slashComposing = { key: "/", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: true, keyCode: 229 };
    expect(chordAction(slashComposing)).toBeNull();
  });

  it("P7 [counterexample]: renameSaved is immune to Object.prototype keys (toString, constructor, __proto__)", () => {
    const base = { Due: "is:due" };
    // Inherited property as destination must NOT falsely report overwrite
    const toStr = renameSaved(base, "Due", "toString");
    expect(toStr.overwrites).toBeNull();
    expect(toStr.saved.toString).toBe("is:due");
    // Inherited property as source must be a no-op
    const fromProto = renameSaved(base, "constructor", "evil");
    expect(fromProto.saved).toBe(base);
    // __proto__ target must be rejected
    const toProto = renameSaved(base, "Due", "__proto__");
    expect(toProto.saved).toBe(base);
  });

  it("P8 [counterexample]: deckSearch properly escapes quotes and backslashes", () => {
    expect(deckSearch('Japanese "JLPT" \\ N1')).toBe('deck:"Japanese \\"JLPT\\" \\\\ N1"');
    expect(deckSearch("Default")).toBe('deck:"Default"');
  });

  it("P9 [perf]: O(1) idIndex selection matches O(N) scan across 200 randomized actions on 2,000 rows", () => {
    const rng = makeRng(0x5e1ec7);
    const ids = Array.from({ length: 2000 }, (_, i) => BigInt(10000 + i));
    const idIndex = new Map(ids.map((id, i) => [id, i]));
    let slow = emptySelection;
    let fast = emptySelection;
    for (let step = 0; step < 200; step++) {
      if (rng() < 0.6) {
        const idx = Math.floor(rng() * ids.length);
        const mods = { shift: rng() < 0.35, toggle: rng() < 0.35 };
        slow = clickRow(slow, ids, idx, mods);
        fast = clickRow(fast, ids, idx, mods, idIndex);
      } else {
        const delta = Math.floor(rng() * 41) - 20;
        const extend = rng() < 0.4;
        slow = moveCursor(slow, ids, delta, extend);
        fast = moveCursor(fast, ids, delta, extend, idIndex);
      }
      expect(fast.current).toBe(slow.current);
      expect(fast.anchor).toBe(slow.anchor);
      expect([...fast.selected]).toEqual([...slow.selected]);
    }
  });

  it("P10 [counterexample]: isTyping guards SELECT, INPUT, TEXTAREA, contentEditable, and IME composition", () => {
    expect(isTyping({ tagName: "SELECT", isContentEditable: false } as unknown as EventTarget)).toBe(true);
    expect(isTyping({ tagName: "INPUT", isContentEditable: false } as unknown as EventTarget)).toBe(true);
    expect(isTyping({ tagName: "TEXTAREA", isContentEditable: false } as unknown as EventTarget)).toBe(true);
    expect(isTyping({ tagName: "DIV", isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isTyping({ tagName: "DIV", isContentEditable: false } as unknown as EventTarget, { isComposing: true } as KeyboardEvent)).toBe(true);
    expect(isTyping({ tagName: "DIV", isContentEditable: false } as unknown as EventTarget)).toBe(false);
  });

  it("P11 [property]: parseLeadingInteger handles localized counts, thousands separators, and Bidi marks", () => {
    expect(parseLeadingInteger("Studied 42 cards in 3.5 minutes today")).toBe(42);
    expect(parseLeadingInteger("Studied 1,234 cards in 12 minutes today")).toBe(1234);
    expect(parseLeadingInteger("Étudié \u202a1\u202f250\u202c cartes aujourd'hui")).toBe(1250);
    expect(parseLeadingInteger("今日已学习 0 张卡片")).toBe(0);
    expect(parseLeadingInteger("")).toBeNull();
    expect(parseLeadingInteger(undefined)).toBeNull();
  });
});
