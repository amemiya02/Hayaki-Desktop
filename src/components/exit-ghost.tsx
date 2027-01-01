// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The way a menu, popover, tooltip or dialog leaves (DESIGN.md › Elevation & Depth).
 * The layer itself is gone at once, so keys, focus, clicks and everything that
 * looks for an open layer go on without waiting. A picture of it fades in its place.
 */
import { useComposedRefs } from "radix-ui/internal";
import { Component, useRef, type ComponentProps } from "react";

type Duration = "--dur-fast" | "--dur-quick";

interface LayerProps extends ComponentProps<"div"> {
  leaves?: Duration;
  /** Radix's: a layer is "closed" for the one moment before it is gone. */
  "data-state"?: string;
}

/**
 * The element of a layer: the one child of Radix's content or overlay, which
 * has `asChild` and so gives it all it has. What is in a layer often comes from
 * the state that closes it, such as the name that a question is about, and the
 * picture must show what was there before that went.
 */
export function Layer(props: LayerProps) {
  // Radix also draws what is in a closed `Select`, outside the page, to know the words of its choices.
  return props["data-state"] ? <Box {...props} /> : props.children;
}

function Box({ leaves = "--dur-quick", ref, ...props }: LayerProps) {
  const own = useRef<HTMLDivElement>(null);
  return (
    <>
      <BeforeClosing closed={props["data-state"] === "closed"} run={() => remember(own.current)} />
      <div {...props} ref={useComposedRefs(ref, own, FADES[leaves])} />
    </>
  );
}

/** Runs when its layer is told to close, before React writes what comes of that into the page. It asks only classes so early. */
class BeforeClosing extends Component<{ closed: boolean; run: () => void }> {
  getSnapshotBeforeUpdate(before: { closed: boolean }) {
    if (this.props.closed && !before.closed) this.props.run();
    return null;
  }
  componentDidUpdate() {}
  render() {
    return null;
  }
}

/** Attributes by which the page, a script or a screen reader could take the picture for the layer. Those that only say how a part is drawn stay. */
const KNOWN_BY = /^(?:id|for|name|role|data-state|aria-(?!checked|pressed|selected|current|invalid).*)$/;

const openedAt = new WeakMap<Element, number>();
/** Another layer came in this frame: it takes the place of the one that leaves. */
let opened = false;

/** Of layers that are closing, until the next frame. */
const pictures = new WeakMap<Element, Picture>();

/** A ref for the layer's element. React takes it back while the element is still in the page. */
function fadeOut(duration: Duration) {
  return (layer: HTMLElement | null) => {
    if (!layer) return;
    // A ref may also be given anew to an element that stays.
    if (!openedAt.has(layer)) {
      openedAt.set(layer, performance.now());
      opened = true;
      requestAnimationFrame(() => (opened = false));
    }
    // Radix's word for a row of a menu that is chosen. What it does is on the page before the menu is told to close.
    const chosen = () => remember(layer);
    layer.addEventListener("menu.itemSelect", chosen, true);
    return () => {
      layer.removeEventListener("menu.itemSelect", chosen, true);
      leave(layer, milliseconds(getComputedStyle(document.documentElement).getPropertyValue(duration)));
    };
  };
}

const FADES: Record<Duration, ReturnType<typeof fadeOut>> = { "--dur-fast": fadeOut("--dur-fast"), "--dur-quick": fadeOut("--dur-quick") };

const still = () => document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Takes the picture of a layer before what closes it changes the page. A row that leaves its menu open takes one for nothing. */
function remember(layer: HTMLElement | null): void {
  if (!layer || pictures.has(layer) || still()) return;
  pictures.set(layer, picture(layer));
  requestAnimationFrame(() => pictures.delete(layer));
}

function leave(layer: HTMLElement, ms: number): void {
  if (opened || still()) return;
  // One that had not finished opening has nothing to fade from.
  if (!ms || typeof layer.animate !== "function" || performance.now() - openedAt.get(layer)! < ms) return;
  const { ghost, placed } = pictures.get(layer) ?? picture(layer);
  // A dialog of progress that was over before it had shown itself.
  if (ghost.style.opacity === "0") return;
  // After React has taken the layer out, and before the next frame is drawn.
  queueMicrotask(() => {
    if (layer.isConnected || opened) return;
    document.body.append(ghost);
    placed();
    const fade = ghost.animate({ opacity: 0 }, { duration: ms, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "forwards" });
    fade.onfinish = fade.oncancel = () => ghost.remove();
    requestAnimationFrame(() => opened && fade.cancel());
  });
}

interface Picture {
  ghost: HTMLElement;
  /** For when it is in the page. */
  placed: () => void;
}

/** A copy that looks the same and does nothing. */
function picture(layer: HTMLElement): Picture {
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
    // One that had only begun to show goes back from there.
    opacity: getComputedStyle(layer).opacity,
    pointerEvents: "none",
  });
  return { ghost, placed: () => scrolled.forEach(([copy, top, left]) => copy.scrollTo(left, top)) };
}

/** A CSS time; the build writes 140ms as .14s. */
export function milliseconds(time: string): number {
  return Number.parseFloat(time) * (/\dms$/.test(time.trim()) ? 1 : 1000) || 0;
}
