// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Each window remembers where it was and how large (REDESIGN-DESKTOP.md
 * §10.2; native-feel 06 › Windowing). The frame is kept in logical pixels
 * per window label and restored before the window is shown, unless it would
 * land off every connected screen.
 */
import { availableMonitors, getCurrentWindow, LogicalPosition, LogicalSize } from "@tauri-apps/api/window";

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized?: boolean;
}

const key = (label: string) => `hayaki.frame.${label}`;

function read(label: string): Frame | null {
  try {
    const value = JSON.parse(localStorage.getItem(key(label)) ?? "null") as Frame | null;
    if (value && [value.x, value.y, value.width, value.height].every(Number.isFinite) && value.width > 0 && value.height > 0) return value;
  } catch {
    // A damaged entry is ignored; the window opens at its default frame.
  }
  return null;
}

/** The part of the frame that must stay on a screen to restore it there. */
const VISIBLE = 120;

/** True when at least a 120 × 120 corner of the frame's top lies on some monitor. */
export function frameIsVisible(frame: Frame, monitors: { x: number; y: number; width: number; height: number }[]): boolean {
  return monitors.some((m) => {
    const left = Math.max(frame.x, m.x);
    const right = Math.min(frame.x + frame.width, m.x + m.width);
    const top = Math.max(frame.y, m.y);
    const bottom = Math.min(frame.y + Math.min(frame.height, VISIBLE), m.y + m.height);
    return right - left >= VISIBLE && bottom - top >= Math.min(VISIBLE, frame.height) - 1;
  });
}

/** Puts the window back where it was. Call before `show()`. */
export async function restoreFrame(): Promise<void> {
  const win = getCurrentWindow();
  const frame = read(win.label);
  if (!frame) return;
  try {
    const monitors = (await availableMonitors()).map((m) => ({
      x: m.position.x / m.scaleFactor,
      y: m.position.y / m.scaleFactor,
      width: m.size.width / m.scaleFactor,
      height: m.size.height / m.scaleFactor,
    }));
    if (!frameIsVisible(frame, monitors)) return;
    await win.setSize(new LogicalSize(frame.width, frame.height));
    await win.setPosition(new LogicalPosition(frame.x, frame.y));
    if (frame.maximized) await win.maximize();
  } catch (error) {
    console.warn("restore window frame", error);
  }
}

/** Saves the window's frame whenever it moves or resizes; returns the stop function. */
export function trackFrame(): () => void {
  const win = getCurrentWindow();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = async () => {
    try {
      if ((await win.isFullscreen()) || (await win.isMinimized())) return;
      const previous = read(win.label);
      if (await win.isMaximized()) {
        if (previous) localStorage.setItem(key(win.label), JSON.stringify({ ...previous, maximized: true }));
        return;
      }
      const factor = await win.scaleFactor();
      const position = (await win.outerPosition()).toLogical(factor);
      const size = (await win.innerSize()).toLogical(factor);
      const frame: Frame = { x: Math.round(position.x), y: Math.round(position.y), width: Math.round(size.width), height: Math.round(size.height) };
      localStorage.setItem(key(win.label), JSON.stringify(frame));
    } catch {
      // The window may be closing; the last saved frame stands.
    }
  };
  const schedule = () => {
    globalThis.clearTimeout(timer);
    timer = globalThis.setTimeout(() => void save(), 300);
  };
  const stops = [win.onMoved(schedule), win.onResized(schedule)];
  return () => {
    globalThis.clearTimeout(timer);
    for (const stop of stops) void stop.then((unlisten) => unlisten());
  };
}

/**
 * Marks `<html data-fullscreen>` while the window fills the screen, so the
 * chrome stops leaving room for the hidden traffic lights.
 */
export function trackFullscreen(): () => void {
  const win = getCurrentWindow();
  const update = async () => {
    try {
      const full = await win.isFullscreen();
      if (full) document.documentElement.dataset.fullscreen = "";
      else delete document.documentElement.dataset.fullscreen;
    } catch {
      // Not available outside Tauri.
    }
  };
  void update();
  const stop = win.onResized(() => void update());
  return () => void stop.then((unlisten) => unlisten());
}

/** Marks the document while its window is not key, so selections turn to their idle grey. */
export function trackWindowFocus(): void {
  const root = document.documentElement;
  const apply = (focused: boolean) => root.toggleAttribute("data-inactive", !focused);
  apply(document.hasFocus());
  void getCurrentWindow()
    .onFocusChanged(({ payload }) => apply(payload))
    .catch(() => undefined);
}
