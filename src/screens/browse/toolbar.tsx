// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Controls for the window toolbar's trailing items (DESIGN.md › Buttons):
 * 28 px high, 8 px radius, 16 px icons, ghost until hovered, a neutral fill
 * when pressed or open. Browse and Statistics put them in with `<ToolbarItems>`.
 */
import { ChevronDown } from "lucide-react";
import { type ButtonHTMLAttributes, forwardRef, type ReactNode } from "react";

import { cn, IconButton } from "@/components/ui";

const toolState =
  "rounded-[8px] text-ink-2 hover:bg-selected-idle hover:text-ink " +
  "aria-pressed:bg-selected aria-pressed:text-ink data-[state=open]:bg-selected data-[state=open]:text-ink";

/** An icon button in the toolbar; `label` is its tooltip and accessible name. */
export const ToolIconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string }>(function ToolIconButton(
  { className, ...props },
  ref,
) {
  return <IconButton ref={ref} size="sm" className={cn("size-7 shrink-0", toolState, className)} {...props} />;
});

/** A pop-up button: a label, the current choice and a chevron. */
export const PopUpButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label?: string; value?: ReactNode; height?: "toolbar" | "bar" }>(
  function PopUpButton({ label, value, height = "toolbar", className, type = "button", ...props }, ref) {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          "inline-flex min-w-0 max-w-[240px] shrink-0 select-none items-center gap-1.5 whitespace-nowrap px-2 text-control",
          "transition-colors duration-[var(--dur-fast)] disabled:opacity-45",
          toolState,
          height === "toolbar" ? "h-7" : "h-[26px] rounded-[6px]",
          // In the bar the choices give way first, down to a few letters; the labels stay whole.
          height === "bar" && value !== undefined && "min-w-[96px] shrink",
          className,
        )}
        {...props}
      >
        {label && <span className={cn("shrink-0", value !== undefined ? "text-ink-3" : undefined)}>{label}</span>}
        {value !== undefined && <span className="min-w-0 truncate font-medium text-ink">{value}</span>}
        <ChevronDown aria-hidden className="size-3 shrink-0 text-ink-3" />
      </button>
    );
  },
);

/** The segmented control's look at toolbar height. */
export const toolSegmented = "rounded-[8px] p-[2px]";
