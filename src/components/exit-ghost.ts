// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The way a menu, popover, tooltip or dialog leaves (DESIGN.md › Elevation & Depth).
 * The layer itself is gone at once, so keys, focus, clicks and everything that
 * looks for an open layer go on without waiting. A picture of it fades in its place.
 */

/** Attributes by which the page, a script or a screen reader could take the picture for the layer. Those that only say how a part is drawn stay. */
const KNOWN_BY = /^(?:id|for|name|role|data-state|aria-(?!checked|pressed|selected|current|invalid).*)$/;

const openedAt = new WeakMap<Element, number>();
/** Another layer came in this frame: it takes the place of the one that leaves. */
let opened = false;

/** A ref for the layer's element. React takes it back while the element is still in the page. */
export function fadeOut(duration: "--dur-fast" | "--dur-quick") {
  return (layer: HTMLElement | null) => {
    if (!layer) return;
    // A ref may also be given anew to an element that stays.
    if (!openedAt.has(layer)) {
      openedAt.set(layer, performance.now());
      opened = true;
      requestAnimationFrame(() => (opened = false));
    }
    return () => leave(layer, milliseconds(getComputedStyle(document.documentElement).getPropertyValue(duration)));
  };
}

function leave(layer: HTMLElement, ms: number): void {
  if (opened || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // One that had not finished opening has nothing to fade from.
  if (!ms || typeof layer.animate !== "function" || performance.now() - openedAt.get(layer)! < ms) return;
  const { ghost, placed } = picture(layer);
  // After React has taken the layer out, and before the next frame is drawn.
  queueMicrotask(() => {
    if (layer.isConnected) return;
    document.body.append(ghost);
    placed();
    const fade = ghost.animate({ opacity: 0 }, { duration: ms, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "forwards" });
    fade.onfinish = fade.oncancel = () => ghost.remove();
    requestAnimationFrame(() => opened && fade.cancel());
  });
}

/** A copy that looks the same and does nothing. `placed` is for when it is in the page. */
function picture(layer: HTMLElement): { ghost: HTMLElement; placed: () => void } {
  const ghost = layer.cloneNode(true) as HTMLElement;
  const box = layer.getBoundingClientRect();
  const parts = [layer, ...layer.querySelectorAll<HTMLElement>("*")];
  const copies = [ghost, ...ghost.querySelectorAll<HTMLElement>("*")];
  const scrolled: [HTMLElement, number, number][] = [];
  copies.forEach((copy, i) => {
    for (const { name } of [...copy.attributes]) if (KNOWN_BY.test(name)) copy.removeAttribute(name);
    const { scrollTop, scrollLeft } = parts[i];
    if (scrollTop || scrollLeft) scrolled.push([copy, scrollTop, scrollLeft]);
    if (copy instanceof HTMLSelectElement) copy.selectedIndex = (parts[i] as HTMLElement as HTMLSelectElement).selectedIndex;
  });
  // These would load or play again. Their room stays.
  for (const medium of ghost.querySelectorAll<HTMLElement>("iframe, object, embed, audio, video")) {
    const room = document.createElement("div");
    room.className = medium.className;
    medium.replaceWith(room);
  }
  ghost.dataset.ghost = "";
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  // app.css stops every animation in it, or it would open once more.
  Object.assign(ghost.style, {
    position: "fixed",
    inset: "auto",
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    minWidth: "0",
    maxWidth: "none",
    maxHeight: "none",
    margin: "0",
    translate: "none",
    pointerEvents: "none",
  });
  return { ghost, placed: () => scrolled.forEach(([copy, top, left]) => copy.scrollTo(left, top)) };
}

/** A CSS time; the build writes 140ms as .14s. */
export function milliseconds(time: string): number {
  return Number.parseFloat(time) * (/\dms$/.test(time.trim()) ? 1 : 1000) || 0;
}
