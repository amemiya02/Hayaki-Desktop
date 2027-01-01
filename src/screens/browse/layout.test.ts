import { describe, expect, it } from "vitest";

import { clampZoom, columnAlignment, columnWidths, editorBelow, gridTemplate, stepZoom, ZOOM_MAX, ZOOM_MIN } from "./layout";

describe("editorBelow", () => {
  it("follows the window shape in auto", () => {
    expect(editorBelow("auto", 900, 1200)).toBe(true);
    expect(editorBelow("auto", 1400, 900)).toBe(false);
    expect(editorBelow("auto", 0, 0)).toBe(false);
  });
  it("ignores the window shape when chosen", () => {
    expect(editorBelow("vertical", 1400, 900)).toBe(true);
    expect(editorBelow("horizontal", 900, 1200)).toBe(false);
  });
});

describe("zoom", () => {
  it("steps by a tenth without drifting", () => {
    let zoom = 1;
    for (let i = 0; i < 3; i++) zoom = stepZoom(zoom, 1);
    expect(zoom).toBe(1.3);
    expect(stepZoom(zoom, -1)).toBe(1.2);
  });
  it("stays within limits and resets", () => {
    expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(stepZoom(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
    expect(stepZoom(1.7, 0)).toBe(1);
  });
  it("repairs a bad stored value", () => {
    expect(clampZoom(Number.NaN)).toBe(1);
    expect(clampZoom(9)).toBe(ZOOM_MAX);
  });
});

describe("columnWidths and gridTemplate (B-02)", () => {
  const cols = ["noteFld", "template", "cardDue", "deck"];
  const base = (key: string) => ({ noteFld: 180, template: 104, cardDue: 148, deck: 160, noteTags: 160, note: 104, question: 180, answer: 180, cardMod: 156 }[key] ?? 100);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

  it("shrinks sort field, Deck and Card Type down to their floors at 560px and below without ever cutting a dated column", () => {
    const at560 = columnWidths(cols, {}, 560, base);
    expect(sum(at560)).toBe(560);
    expect(at560[0]).toBeGreaterThanOrEqual(140);
    expect(at560[1]).toBeGreaterThanOrEqual(76);
    expect(at560[2]).toBe(148); // dated column never shrinks
    expect(at560[3]).toBeGreaterThanOrEqual(120);

    // Below all floors: stops shrinking and lets the table scroll sideways; dated column stays whole.
    const at400 = columnWidths(cols, {}, 400, base);
    expect(at400).toEqual([140, 76, 148, 120]);
    expect(sum(at400)).toBe(484);
  });

  it("grows sort field first up to 420px, then Deck/Card Type/etc. in proportion to their caps, then the rest to sort field", () => {
    // 900px: base sum is 592, extra 308 -> sort field takes 240 (to 420), remaining 68 split between template (104) and deck (160).
    const at900 = columnWidths(cols, {}, 900, base);
    expect(sum(at900)).toBe(900);
    expect(at900[0]).toBe(420);
    expect(at900[1]).toBeGreaterThan(104);
    expect(at900[1]).toBeLessThanOrEqual(200);
    expect(at900[2]).toBe(148);
    expect(at900[3]).toBeGreaterThan(160);
    expect(at900[3]).toBeLessThanOrEqual(320);

    // 1200px: template hits 200, deck hits 320, remaining 112 goes back to sort field (420 + 112 = 532).
    const at1200 = columnWidths(cols, {}, 1200, base);
    expect(at1200).toEqual([532, 200, 148, 320]);
    expect(gridTemplate(cols, {}, 1200, base)).toBe("532px 200px 148px 320px");

    // 1600px: sort field gets the rest (932), leaving no gap after the last column.
    const at1600 = columnWidths(cols, {}, 1600, base);
    expect(at1600).toEqual([932, 200, 148, 320]);
    expect(sum(at1600)).toBe(1600);
  });

  it("keeps any column width the user dragged fixed at every viewport width", () => {
    const dragged = { deck: 250 };
    for (const available of [560, 900, 1200, 1600]) {
      const ws = columnWidths(cols, dragged, available, base);
      expect(ws[3], `deck at ${available}px`).toBe(250);
      expect(ws[2], `cardDue at ${available}px`).toBe(148);
    }
    expect(columnWidths(cols, { noteFld: 300 }, 1200, base)[0]).toBe(300);
  });

  it("aligns dates to the start and counts, percentages and intervals to the end", () => {
    for (const key of ["cardDue", "cardMod", "noteCrt", "noteMod", "noteFld", "deck", "noteTags", "note", "question", "answer"]) {
      expect(columnAlignment(key, "cards"), key).toBe("start");
    }
    expect(columnAlignment("template", "cards")).toBe("start");
    expect(columnAlignment("template", "notes")).toBe("end");
    for (const key of ["cardEase", "cardLapses", "cardIvl", "cardReps", "originalPosition", "stability", "difficulty", "retrievability"]) {
      expect(columnAlignment(key, "cards"), key).toBe("end");
    }
  });
});
