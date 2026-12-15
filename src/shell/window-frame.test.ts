// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { describe, expect, it } from "vitest";

import { frameIsVisible } from "./window-frame";

const main = { x: 0, y: 0, width: 1440, height: 900 };
const right = { x: 1440, y: 0, width: 1920, height: 1080 };

describe("frameIsVisible", () => {
  it("restores a frame that lies on a monitor", () => {
    expect(frameIsVisible({ x: 100, y: 80, width: 1100, height: 720 }, [main])).toBe(true);
  });

  it("restores a frame on a second monitor while it is connected", () => {
    const frame = { x: 1600, y: 100, width: 1200, height: 800 };
    expect(frameIsVisible(frame, [main, right])).toBe(true);
    expect(frameIsVisible(frame, [main])).toBe(false);
  });

  it("refuses a frame whose top edge is off every screen", () => {
    expect(frameIsVisible({ x: 100, y: -600, width: 1100, height: 700 }, [main])).toBe(false);
    expect(frameIsVisible({ x: 1400, y: 100, width: 800, height: 600 }, [main])).toBe(false);
  });
});
