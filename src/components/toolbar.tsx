// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The controls of every toolbar: the main window's, the Add window's and
 * Browse's scope bar (DESIGN.md › Buttons). Plain until the pointer is on
 * them, and filled while they are switched on or their menu is open.
 */
import { ChevronDown } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

import { ariaChord } from "@/lib/chord";

import { Keys } from "./keys";
import { buttonVariants, cn, Spinner, Tooltip } from "./ui";

const toolBase =
  "inline-flex select-none items-center gap-1.5 whitespace-nowrap text-control " +
  // As in `Button`: a press shows in the same frame and lets go over --dur-fast.
  "transition-[background-color,color,opacity] duration-[var(--dur-fast)] ease-standard active:duration-0 " +
  "disabled:pointer-events-none disabled:opacity-45";

// Only a button with a menu (`aria-haspopup`) is filled while it is expanded: a panel says itself that it is there.
const toolStates = "hover:bg-hover active:bg-press aria-pressed:bg-selected [&[aria-haspopup][aria-expanded=true]]:bg-selected";

// An icon is `ink` while its button is hovered, pressed, switched on or open, alone and beside words.
const toolIcon = "text-ink-2 hover:text-ink active:text-ink aria-pressed:text-ink [&[aria-haspopup][aria-expanded=true]]:text-ink";
const toolIconByWords =
  "[&>svg]:text-ink-2 hover:[&>svg]:text-ink active:[&>svg]:text-ink aria-pressed:[&>svg]:text-ink [&[aria-haspopup][aria-expanded=true]>svg]:text-ink";

export interface ToolbarButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** The tooltip, and the accessible name of an icon-only button. */
  label?: string;
  keys?: string;
  iconOnly?: boolean;
  /** The one action the area or page is for: an accent fill, with its key in a cap where the main window's toolbar has the room. */
  prominent?: boolean;
  /** A prominent button at work: a spinner in the place of its key, or of its words where the key is left out, so that nothing beside it moves. */
  busy?: boolean;
}

export const ToolbarButton = forwardRef<HTMLButtonElement, ToolbarButtonProps>(function ToolbarButton(
  { label, keys, iconOnly, prominent, busy, className, children, type = "button", ...props },
  ref,
) {
  const button = (
    <button
      ref={ref}
      type={type}
      aria-label={iconOnly ? label : undefined}
      aria-keyshortcuts={ariaChord(keys)}
      aria-busy={busy || undefined}
      className={cn(
        toolBase,
        "h-7 shrink-0 justify-center rounded-[7px] [&_svg]:size-4 [&_svg]:shrink-0",
        // In the narrowest window an icon gives up the 2px on each side that it can spare.
        iconOnly ? "w-8 @max-[700px]/toolbar:w-7" : "px-2.5 font-medium text-ink",
        prominent ? ["relative font-semibold", buttonVariants.primary] : [toolStates, iconOnly ? toolIcon : toolIconByWords],
        prominent && busy && "@max-[700px]/toolbar:text-transparent",
        className,
      )}
      {...props}
    >
      {children}
      {prominent && keys && (
        <span className="relative -me-0.5 ms-0.5 grid shrink-0 place-items-center @max-[700px]/toolbar:hidden">
          <Keys keys={keys} onAccent className={busy ? "invisible" : undefined} />
          {busy && <Spinner className="absolute size-3.5! text-on-accent" />}
        </span>
      )}
      {prominent && busy && (
        <span className="absolute inset-0 hidden place-items-center @max-[700px]/toolbar:grid">
          <Spinner className="size-3.5! text-on-accent" />
        </span>
      )}
    </button>
  );
  return label ? (
    <Tooltip content={label} keys={keys}>
      {button}
    </Tooltip>
  ) : (
    button
  );
});

/** A pop-up button: what is chosen, and of what. Its menu or list is the caller's. */
export const PopUpButton = forwardRef<
  HTMLButtonElement,
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value"> & { label?: string; value?: ReactNode; height?: "toolbar" | "bar" }
>(function PopUpButton({ label, value, height = "toolbar", className, type = "button", ...props }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        toolBase,
        toolStates,
        "min-w-0 max-w-[240px] shrink-0",
        height === "toolbar" ? "h-7 rounded-[7px] px-2.5" : "h-[26px] rounded-[6px] px-2",
        // In the bar the choices give way first, down to a few letters; the labels stay whole.
        height === "bar" && value !== undefined && "min-w-[96px] shrink",
        className,
      )}
      {...props}
    >
      {/* In the narrowest window what is chosen takes the room of what it is of. */}
      {label && <span className={cn("shrink-0", value !== undefined ? "text-ink-3 @max-[520px]/toolbar:hidden" : "text-ink-2")}>{label}</span>}
      {value !== undefined && <span className="min-w-0 truncate font-medium text-ink">{value}</span>}
      <ChevronDown aria-hidden className="size-3 shrink-0 text-ink-3" />
    </button>
  );
});

/** Icon buttons that belong together, 2px apart. Each is still an item of the toolbar's own row, and gives way in it. */
export function ToolbarGroup({ children }: { children: ReactNode }) {
  return <div className="contents *:not-last:-me-1">{children}</div>;
}

/** A hairline between two groups of items. The 6px on each side of it are the toolbar's own gap. */
export function ToolbarDivider() {
  return <span aria-hidden className="h-4 w-px shrink-0 bg-line" />;
}
