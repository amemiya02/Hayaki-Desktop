// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Hayaki's base controls, built on Radix primitives with the app's tokens. */
import { clsx, type ClassValue } from "clsx";
import { Check, ChevronDown, ChevronRight, ChevronUp, CircleAlert, X } from "lucide-react";
import { DropdownMenu, Dialog as RadixDialog, Popover, Select, Tooltip as RadixTooltip } from "radix-ui";
import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type ComponentProps, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type KeyboardEvent, type PointerEvent, type ReactNode, type SelectHTMLAttributes } from "react";
import { toast, Toaster } from "sonner";
import { extendTailwindMerge } from "tailwind-merge";

import { ariaChord, displayChord } from "@/lib/chord";
import { errorMessage, isComposing } from "@/lib/dom";
import { passOn } from "@/lib/handled-keys";
import { t, tr } from "@/lib/i18n";
import { reportUnhandled } from "@/lib/unhandled";

import { focusFirstControl, focusOwner, returnFocus } from "./dialog-focus";
import { fadeOut } from "./exit-ghost";
import { Keys } from "./keys";
import { clampTo, parseNumber, placesOf, stepFrom } from "./number-field";

/** The app's own scale names, so `cn` keeps a size and a colour side by side. */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["micro", "caption", "control", "body", "title", "heading", "headline", "display"],
      shadow: ["pop", "thumb", "knob", "ring", "ring-danger", "ring-inset", "ring-row"],
      animate: ["fade-in", "pop-in", "dialog-in"],
    },
  },
});

export function cn(...values: ClassValue[]): string {
  return twMerge(clsx(values));
}

/* ------------------------------ Buttons ------------------------------ */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg";

const buttonBase =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium select-none " +
  // A press shows in the same frame and lets go over --dur-fast. Nothing moves or scales.
  "transition-[background-color,border-color,color,opacity] duration-[var(--dur-fast)] ease-standard active:duration-0 " +
  "disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0";

/** Exported for its test: every variant answers a hover and a press. */
export const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-press",
  secondary: "border border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-2 active:border-line-strong active:bg-surface-3",
  // `aria-haspopup` tells a button whose menu is open from one that opened a part of the page.
  ghost:
    "text-ink-2 hover:bg-hover hover:text-ink active:bg-press active:text-ink aria-pressed:bg-selected aria-pressed:text-ink " +
    "[&[aria-haspopup][aria-expanded=true]]:bg-press [&[aria-haspopup][aria-expanded=true]]:text-ink",
  danger: "bg-danger text-on-danger hover:bg-danger-hover active:bg-danger-press",
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: "h-7 px-2.5 text-control rounded-[7px]",
  md: "h-8 px-3.5 text-control rounded-[8px]",
  lg: "h-10 px-5 text-body rounded-[10px]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", className, type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonBase, buttonVariants[variant], buttonSizes[size], className)}
      {...props}
    />
  );
});

export const IconButton = forwardRef<HTMLButtonElement, ButtonProps & { label: string; keys?: string }>(function IconButton(
  { label, keys, className, size = "md", variant = "ghost", ...props },
  ref,
) {
  const box = size === "sm" ? "size-7" : size === "lg" ? "size-10" : "size-8";
  return (
    <Tooltip content={label} keys={keys}>
      <Button
        ref={ref}
        aria-label={label}
        aria-keyshortcuts={ariaChord(keys)}
        variant={variant}
        size={size}
        className={cn(box, "px-0", className)}
        {...props}
      />
    </Tooltip>
  );
});

/* ------------------------------ Tooltip ------------------------------ */

const MODIFIER = /^(?:Shift|Control|Alt|AltGraph|Meta|CapsLock|Fn)$/;
/** These lead to the next control, which then says its name. */
const MOVES = /^(?:Tab|Arrow\w+|Home|End)$/;

/** Puts the tooltip away that is open; Radix shows one at a time. */
let closeTooltip: (() => void) | null = null;
/** When the last key did something: a tooltip that was on its way would lie over what comes of it. */
let keyAt = -Infinity;
const DELAY = 500;

export function TooltipProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    const listener = (e: globalThis.KeyboardEvent) => {
      if (MODIFIER.test(e.key)) return;
      keyAt = MOVES.test(e.key) ? -Infinity : performance.now();
      closeTooltip?.();
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);
  return (
    <RadixTooltip.Provider delayDuration={DELAY} skipDelayDuration={200}>
      {children}
    </RadixTooltip.Provider>
  );
}

/** What a control is called, and its keys after it. It goes at the first key, which still does what it does. */
export function Tooltip({ content, keys, children, side = "bottom" }: { content: ReactNode; keys?: string; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    closeTooltip = close;
    return () => {
      if (closeTooltip === close) closeTooltip = null;
    };
  }, [open]);
  return (
    <RadixTooltip.Root open={open} onOpenChange={(next) => setOpen(next && performance.now() - keyAt > DELAY)}>
      {/* A control that is given the focus back, as by a dialog closed with the mouse, has nothing to say. */}
      <RadixTooltip.Trigger asChild onFocus={(e) => !e.currentTarget.matches(":focus-visible") && e.preventDefault()}>
        {children}
      </RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          ref={fadeFast}
          side={side}
          sideOffset={6}
          collisionPadding={8}
          onEscapeKeyDown={passOn}
          className="z-50 flex max-w-[280px] origin-[var(--radix-popper-transform-origin)] items-baseline gap-2 text-balance rounded-[6px] bg-ink px-2 py-1 text-caption font-medium text-bg shadow-pop data-[state=delayed-open]:animate-pop-in"
        >
          <span className="min-w-0">{content}</span>
          {keys && <span className="tabular shrink-0 font-normal opacity-70">{displayChord(keys)}</span>}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}

/* ------------------------------ Popovers ------------------------------ */

/** Lets a layer's picture fade after it has gone: given to its element as `ref`. */
export const fadeQuick = fadeOut("--dur-quick");
const fadeFast = fadeOut("--dur-fast");

/** The one box that floats over the page. It opens from the corner of what opened it. */
export const popoverSurface =
  "z-50 origin-[var(--radix-popper-transform-origin)] animate-pop-in rounded-[10px] border border-line bg-raised text-ink shadow-pop outline-none";

/** A popover: `p-3` for a form or a text, `p-1` for a list. */
export function PopoverContent({ className, ...props }: ComponentProps<typeof Popover.Content>) {
  return (
    <Popover.Portal>
      <Popover.Content ref={fadeQuick} sideOffset={6} collisionPadding={8} {...props} className={cn(popoverSurface, className)} />
    </Popover.Portal>
  );
}

/* ------------------------------ Fields ------------------------------ */

/** The field look, shared by inputs, selects and other one-line controls. */
export const fieldClass =
  "h-8 w-full rounded-[8px] border border-line bg-surface px-2.5 text-control font-normal text-ink " +
  "placeholder:text-ink-3 outline-none transition-[border-color,box-shadow] duration-[var(--dur-fast)] " +
  "hover:border-line-strong focus:border-accent focus:shadow-ring focus-visible:outline-none " +
  "aria-[invalid=true]:border-danger aria-[invalid=true]:focus:border-danger aria-[invalid=true]:focus:shadow-ring-danger " +
  "disabled:opacity-45";

export const TextField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextField(
  { className, ...props },
  ref,
) {
  return <input ref={ref} className={cn(fieldClass, className)} {...props} />;
});

/** The system's own pop-up menu behind the field look. `className` sizes it. */
export function SelectField({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={cn("relative flex w-full", className)}>
      <select className={cn(fieldClass, "appearance-none truncate pe-8")} {...props} />
      <ChevronDown aria-hidden className="pointer-events-none absolute end-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
    </span>
  );
}

export interface Choice<T extends string | number> {
  value: T;
  label: string;
  disabled?: boolean;
}

/**
 * A pop-up of a few choices. All are equally wide, so that they line up down a
 * page. `SelectField` is for lists that may run to hundreds, which this one
 * would draw in full.
 */
export function ChoiceField<T extends string | number>({
  value,
  choices,
  onChange,
  label,
  id,
  disabled,
  inDialog,
}: {
  value: T;
  choices: Choice<T>[];
  onChange: (value: T) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  /** Narrower, for the rows of a dialog. */
  inDialog?: boolean;
}) {
  // Items are known by their place, as Radix takes no empty value.
  return (
    <Select.Root disabled={disabled} value={String(choices.findIndex((c) => c.value === value))} onValueChange={(index) => onChange(choices[Number(index)].value)}>
      <Select.Trigger
        id={id}
        aria-label={label}
        onPointerEnter={(e) => {
          // The whole text as a tooltip, only when the field had to cut it.
          const text = e.currentTarget.firstElementChild as HTMLElement;
          e.currentTarget.title = text.scrollWidth > text.clientWidth ? (text.textContent ?? "") : "";
        }}
        onKeyDown={(e) => {
          // ⌘↩ is the page's Save. Radix would open the list on it as well.
          if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
          e.preventDefault();
          passOn(e.nativeEvent);
        }}
        className={cn(
          "inline-flex h-8 max-w-full shrink-0 items-center justify-between gap-2 rounded-[8px] border border-line bg-surface px-2.5 text-start text-control font-normal text-ink outline-none",
          inDialog ? "w-[220px]" : "w-[260px]",
          "transition-[border-color,box-shadow] duration-[var(--dur-fast)] hover:border-line-strong disabled:opacity-45",
          "focus-visible:border-accent focus-visible:shadow-ring focus-visible:outline-none data-[state=open]:border-accent",
        )}
      >
        <span className="min-w-0 truncate">
          <Select.Value />
        </span>
        <Select.Icon>
          <ChevronDown className="size-3.5 shrink-0 text-ink-3" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          ref={fadeQuick}
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          align="end"
          className={cn(menuSurface, "min-w-[var(--radix-popper-anchor-width)] overflow-hidden [--menu-lead:32px]")}
        >
          <Select.ScrollUpButton className="grid h-5 place-items-center text-ink-3">
            <ChevronUp className="size-3.5" />
          </Select.ScrollUpButton>
          <Select.Viewport>
            {choices.map((choice, index) => (
              <Select.Item key={index} value={String(index)} disabled={choice.disabled} className={cn(menuItemClass, "h-auto min-h-7 py-1")}>
                {choice.value === value && <MenuTick />}
                <Select.ItemText>{choice.label}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="grid h-5 place-items-center text-ink-3">
            <ChevronDown className="size-3.5" />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

export interface NumberFieldProps {
  value: number;
  onChange: (value: number) => void;
  label: string;
  id?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Shown as a percentage, stored as a proportion. */
  percentage?: boolean;
  /** What the number counts, such as "mins". */
  unit?: string;
  disabled?: boolean;
  /** 112px wide instead of 144, where the label needs the room. */
  compact?: boolean;
  onFocus?: () => void;
}

/**
 * A spin box like Anki's: type a number and it commits on blur or Enter,
 * clamped to its range; the arrow keys and the steppers move one step, ten
 * with Shift (PageUp and PageDown too). Figures are tabular so values do not
 * shift as they change. All are equally wide; only a long unit, such as another
 * language's word for days, widens one, because the number keeps room for five
 * figures, its padding and the caret.
 */
export function NumberField({ value, onChange, label, id, min = 0, max = 9999, step = 1, percentage, unit = percentage ? "%" : undefined, disabled, compact, onFocus }: NumberFieldProps) {
  const multiplier = percentage ? 100 : 1;
  const range = { min, max, step };
  const shownPlaces = Math.max(0, placesOf(step) - (percentage ? 2 : 0));
  const text = (value * multiplier).toFixed(shownPlaces);
  const [draft, setDraft] = useState<string | null>(null);

  const set = (next: number) => {
    const clamped = clampTo(next, range);
    if (!Number.isNaN(clamped) && clamped !== value) onChange(clamped);
  };
  const current = () => {
    const typed = draft !== null ? parseNumber(draft) / multiplier : Number.NaN;
    return Number.isNaN(typed) ? value : typed;
  };
  const commit = () => {
    if (draft !== null) set(parseNumber(draft) / multiplier);
    setDraft(null);
  };
  const nudge = (direction: 1 | -1, big: boolean) => {
    const next = stepFrom(current(), direction, range, big);
    setDraft(null);
    set(next);
  };

  const stepper = (direction: 1 | -1) => {
    const atEnd = direction === 1 ? value >= max : value <= min;
    return (
      <button
        type="button"
        tabIndex={-1}
        aria-label={t(direction === 1 ? "common.increase" : "common.decrease")}
        disabled={disabled || atEnd}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => nudge(direction, e.shiftKey)}
        className={cn(
          "grid size-6 place-items-center rounded-[6px] text-ink-3",
          "transition-colors duration-[var(--dur-fast)] hover:bg-hover hover:text-ink active:bg-press active:duration-0",
          "disabled:pointer-events-none disabled:opacity-45",
        )}
      >
        {direction === 1 ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
      </button>
    );
  };

  return (
    // A label, so a click anywhere in the field but its steppers reaches the input.
    <label
      className={cn(
        "flex h-8 w-fit shrink-0 items-center gap-1 rounded-[8px] border border-line bg-surface pe-1 text-control font-normal text-ink transition-[border-color,box-shadow] duration-[var(--dur-fast)]",
        compact ? "min-w-28" : "min-w-36",
        "hover:border-line-strong focus-within:border-accent focus-within:shadow-ring",
        disabled && "opacity-45",
      )}
    >
      <input
        id={id}
        inputMode={placesOf(step) ? "decimal" : "numeric"}
        role="spinbutton"
        aria-label={unit && !percentage ? `${label} (${unit})` : label}
        aria-valuemin={min * multiplier}
        aria-valuemax={max * multiplier}
        aria-valuenow={Number(text)}
        aria-valuetext={percentage ? `${text}%` : undefined}
        disabled={disabled}
        value={draft ?? text}
        onFocus={onFocus}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !isComposing(e.nativeEvent)) commit();
          else if (e.key === "ArrowUp" || e.key === "PageUp") (e.preventDefault(), nudge(1, e.shiftKey || e.key === "PageUp"));
          else if (e.key === "ArrowDown" || e.key === "PageDown") (e.preventDefault(), nudge(-1, e.shiftKey || e.key === "PageDown"));
          else if (e.key === "Escape" && draft !== null) (e.stopPropagation(), setDraft(null));
        }}
        className="tabular h-full w-[calc(5ch+11px)] grow bg-transparent ps-2.5 text-end outline-none focus-visible:outline-none"
      />
      {unit && (
        <span aria-hidden className="text-caption text-ink-2">
          {unit}
        </span>
      )}
      <span className="flex gap-px">
        {stepper(-1)}
        {stepper(1)}
      </span>
    </label>
  );
}

/** An on/off setting: accent track when on, the strong hairline when off. */
export function Switch({
  checked,
  onChange,
  label,
  id,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors duration-[var(--dur)] ease-standard",
        "disabled:opacity-45",
        checked ? "bg-accent" : "bg-line-strong",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute start-[3px] top-[3px] size-4 rounded-full shadow-knob transition-[translate,background-color] duration-[var(--dur-quick)] ease-standard",
          checked ? "translate-x-4 bg-on-accent rtl:-translate-x-4" : "bg-knob",
        )}
      />
    </button>
  );
}

/** A tick box with its label. The whole row, 28px at least, takes the click. */
export function Checkbox({ checked, onChange, children, disabled, className }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode; disabled?: boolean; className?: string }) {
  return (
    <label className={cn("group/check flex min-h-7 items-start gap-2.5 py-1 text-control text-ink", disabled && "opacity-45", className)}>
      <span className="relative flex h-[1lh] w-4 shrink-0 items-center justify-center">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className={cn(
            "size-4 appearance-none rounded-[4px] border transition-colors duration-[var(--dur-fast)]",
            checked ? "border-accent bg-accent" : "border-ink-3 bg-surface",
            !checked && !disabled && "group-hover/check:border-ink-2 group-active/check:bg-ink/6",
          )}
        />
        {checked && <Check aria-hidden className="pointer-events-none absolute size-3 text-on-accent" />}
      </span>
      <span className="min-w-0">{children}</span>
    </label>
  );
}

/** One of a few, each on a line of its own. The arrow keys move the choice, as in the system's own. */
export function Radio<T extends string | number>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const rtl = document.documentElement.dir === "rtl";
    const ahead = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    const step = e.key === "ArrowDown" || e.key === ahead ? 1 : e.key === "ArrowUp" || e.key === back ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex flex-col", className)}>
      {options.map((option, index) => {
        const chosen = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={chosen}
            tabIndex={chosen ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              "group/radio flex min-h-8 items-center gap-2 rounded-[8px] px-2 py-1 text-start text-control font-normal text-ink outline-none",
              "transition-colors duration-[var(--dur-fast)] hover:bg-hover active:bg-press active:duration-0 focus-visible:shadow-ring-inset",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "grid size-4 shrink-0 place-items-center rounded-full border transition-colors duration-[var(--dur-fast)]",
                chosen ? "border-accent bg-accent" : "border-ink-3 bg-surface group-hover/radio:border-ink-2",
              )}
            >
              <span className={cn("size-1.5 rounded-full bg-on-accent transition-[scale] duration-[var(--dur-quick)] ease-out", !chosen && "scale-0")} />
            </span>
            <span className="min-w-0">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------ Menus ------------------------------ */

export const Menu = DropdownMenu.Root;
export const MenuTrigger = DropdownMenu.Trigger;

/**
 * A list of 28px rows, which scrolls with its first and last one clear of the
 * edge when it is taller than its room. One row with a check is enough for
 * every row to keep its place (`--menu-lead`), so the words line up.
 */
export const menuSurface =
  popoverSurface +
  " max-h-[var(--radix-popper-available-height)] min-w-[200px] overflow-y-auto overscroll-contain scroll-py-1 p-1 " +
  "[--menu-lead:8px] has-[[aria-checked],[aria-pressed]]:[--menu-lead:32px]";

/** A row of a menu or of a popover's list. What marks the row in hand comes with its kind: `menuItemClass`, or cmdk's `data-selected`. */
export const menuRowClass =
  "relative flex h-7 cursor-default select-none items-center gap-2 rounded-[6px] pe-2 ps-[var(--menu-lead,8px)] text-control text-ink outline-none " +
  "[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-2";

export const menuItemClass = menuRowClass + " data-[highlighted]:bg-highlight data-[disabled]:opacity-45";

/** The check in the place that `--menu-lead` keeps for it. */
export function MenuTick() {
  return (
    <span aria-hidden className="absolute start-2 grid size-4 place-items-center">
      <Check className="!size-3.5 !text-ink" />
    </span>
  );
}

/**
 * For a menu that has closed: the focus goes back to where it was, unless what
 * the item opened has it already. An `autoFocus` field takes it before its
 * dialog's focus trap listens, so the trap would not bring it back. A button of
 * a page marked `data-focus-home` leaves it to the page, as after a dialog.
 */
export function keepFocusTaken(event: Event): void {
  if (document.activeElement !== document.body) return event.preventDefault();
  const trigger = (event.currentTarget as Element).getAttribute("aria-labelledby") ?? "";
  const home = document.getElementById(trigger)?.closest<HTMLElement>("[data-focus-home]");
  if (!home) return;
  event.preventDefault();
  home.focus({ preventScroll: true });
}

export function MenuContent({ className, ...props }: ComponentProps<typeof DropdownMenu.Content>) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        ref={fadeQuick}
        align="end"
        sideOffset={6}
        collisionPadding={8}
        onCloseAutoFocus={keepFocusTaken}
        {...props}
        className={cn(menuSurface, className)}
      />
    </DropdownMenu.Portal>
  );
}

export function MenuShortcut({ children }: { children: string }) {
  return <Keys keys={children} form="text" className="ms-auto ps-6 in-data-highlighted:text-ink-2" />;
}

export function MenuItem({
  children,
  shortcut,
  onSelect,
  danger,
  disabled,
}: {
  children: ReactNode;
  shortcut?: string;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      disabled={disabled}
      className={cn(menuItemClass, danger && "text-danger [&_svg]:text-danger")}
    >
      {children}
      {shortcut && <MenuShortcut>{shortcut}</MenuShortcut>}
    </DropdownMenu.Item>
  );
}

export interface MenuCheckItemProps {
  children: ReactNode;
  checked: boolean;
  onSelect: () => void;
  shortcut?: string;
  icon?: ReactNode;
  /** It can be combined with others, so the menu stays open for the next. */
  keepOpen?: boolean;
  /** One of several, of which one is always chosen. */
  choice?: boolean;
}

/** A row that is on or off. */
export function MenuCheckItem({ children, checked, onSelect, shortcut, icon, keepOpen, choice }: MenuCheckItemProps) {
  return (
    <DropdownMenu.CheckboxItem
      checked={checked}
      onSelect={(e) => {
        if (keepOpen) e.preventDefault();
        onSelect();
      }}
      {...(choice && { role: "menuitemradio" })}
      className={menuItemClass}
    >
      {checked && <MenuTick />}
      {icon}
      {children}
      {shortcut && <MenuShortcut>{shortcut}</MenuShortcut>}
    </DropdownMenu.CheckboxItem>
  );
}

export const menuSeparatorClass = "mx-2 my-1 h-px bg-line";

export function MenuSeparator() {
  return <DropdownMenu.Separator className={menuSeparatorClass} />;
}

export const menuLabelClass = "flex h-6 items-center px-2 text-micro font-semibold text-ink-3";

export function MenuLabel({ children }: { children: ReactNode }) {
  return <DropdownMenu.Label className={menuLabelClass}>{children}</DropdownMenu.Label>;
}

/** Ends a row that opens something beside it. */
export function MenuChevron() {
  return <ChevronRight aria-hidden className="ms-auto !size-3.5 !text-ink-3 rtl:rotate-180" />;
}

export function SubMenu({ label, icon, children }: { label: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger className={cn(menuItemClass, "data-[state=open]:bg-highlight")}>
        {icon}
        {label}
        <MenuChevron />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent ref={fadeQuick} sideOffset={4} collisionPadding={8} className={menuSurface}>
          {children}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}

/* ------------------------------ Dialogs ------------------------------ */

/**
 * The content of a dialog. It opens on its first control, and what had the
 * focus before gets it back. A page worked by keys marks what hears them with
 * `data-focus-home`: focus goes there when nothing else can take it, and never
 * to a button of that page, which the next Space or Enter would press again.
 */
export function ModalContent({ className, ...props }: Omit<ComponentProps<typeof RadixDialog.Content>, "ref" | "onOpenAutoFocus" | "onCloseAutoFocus">) {
  // Read while rendering: an `autoFocus` field has the focus before any effect runs.
  const [before] = useState(focusOwner);
  return (
    <RadixDialog.Content
      {...props}
      // After the props: Radix's portal hands what it holds a ref of its own, for the way out that this one replaces.
      ref={fadeQuick}
      // `raised` is lighter than `surface-2` in Dark and Black, so a group in a dialog is recessed there.
      className={cn("dark:[--group:var(--surface)]", className)}
      onOpenAutoFocus={focusFirstControl}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        returnFocus(before);
      }}
    />
  );
}

/** What lies over the window behind a dialog. */
export function Scrim({ className }: { className?: string }) {
  return <RadixDialog.Overlay ref={fadeQuick} className={cn("fixed inset-0 z-40 animate-fade-in bg-[var(--scrim)]", className)} />;
}

/** The box of a dialog, in the middle of the window unless placed otherwise. */
export const dialogSurface =
  "fixed left-1/2 top-1/2 z-50 max-w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 animate-dialog-in " +
  "rounded-[14px] border border-line bg-raised shadow-pop outline-none";

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  width = 440,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <Scrim />
        <ModalContent style={{ width }} className={cn(dialogSurface, "flex max-h-[86vh] flex-col")}>
          <div className="flex items-start gap-3 px-5 pb-2 pt-5">
            <div className="min-w-0 flex-1">
              <RadixDialog.Title className="text-title font-semibold text-ink">{title}</RadixDialog.Title>
              {description ? (
                <RadixDialog.Description asChild>
                  <div className="mt-1.5 text-control text-ink-2">{description}</div>
                </RadixDialog.Description>
              ) : (
                <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
              )}
            </div>
            <RadixDialog.Close asChild>
              <IconButton label={t("common.close")} size="sm" className="-me-1 -mt-1">
                <X />
              </IconButton>
            </RadixDialog.Close>
          </div>
          {children && <div className="min-h-0 overflow-auto px-5 py-2">{children}</div>}
          {footer && <div data-dialog-footer className="flex justify-end gap-2 px-5 pb-5 pt-3">{footer}</div>}
        </ModalContent>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/**
 * Says what is going on and takes all input until it is over. What is quick
 * passes unseen: it shows only after a moment, though it takes input at once,
 * or with `inputUntilShown` only from then on.
 */
export function ProgressDialog({
  open,
  title,
  note,
  share = null,
  detail,
  inputUntilShown = false,
}: {
  open: boolean;
  title: string;
  /** What this means for the person meanwhile. */
  note?: string;
  /** How much is done, 0 to 1; null draws no bar. */
  share?: number | null;
  detail?: string;
  /** Until it shows, clicks and typing still reach the window: nothing they do can go wrong. */
  inputUntilShown?: boolean;
}) {
  const late = useLate(open);
  const percent = share === null ? null : Math.round(share * 100);
  return (
    <RadixDialog.Root open={open && (late || !inputUntilShown)}>
      <RadixDialog.Portal>
        {/* They fade in when they show, not when they start to take input. */}
        <Scrim className={cn(!late && "animate-none opacity-0")} />
        <ModalContent className={cn(dialogSurface, "flex w-[360px] items-start gap-3 px-5 py-4", !late && "animate-none opacity-0")}>
          <Spinner className="mt-0.5 text-accent" />
          <div className="min-w-0 flex-1">
            <RadixDialog.Title className="text-body font-medium text-ink">{title}</RadixDialog.Title>
            <RadixDialog.Description className={note ? "mt-1 text-control text-ink-2" : "sr-only"}>{note || title}</RadixDialog.Description>
            {percent !== null && (
              <div
                role="progressbar"
                aria-label={title}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-3"
              >
                <div className="h-full rounded-full bg-accent transition-[width] duration-[var(--dur-fast)]" style={{ width: `${percent}%` }} />
              </div>
            )}
            {detail && <p className={cn("text-caption tabular-nums text-ink-2", note ? "mt-2" : "mt-0.5")}>{detail}</p>}
          </div>
        </ModalContent>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/* ------------------------------ Toasts ------------------------------ */

/** What a notice had to cut can be read by pointing at it. */
function tellWhole({ target }: PointerEvent<HTMLElement>) {
  const text = (target as HTMLElement).closest<HTMLElement>("[data-title], [data-description]");
  if (text) text.title = text.scrollHeight > text.clientHeight ? text.innerText : "";
}

/**
 * Notices: as wide as their words, on one line of 40px, two at most. Sonner
 * unstyled, in the app's tokens; how they come and go is in app.css.
 */
export function AppToaster() {
  useEffect(() => reportUnhandled(), []);
  return (
    <div className="contents" onPointerOver={tellWhole}>
      <Toaster
        position="bottom-center"
        gap={8}
        expand
        visibleToasts={2}
        // Study lifts them over its buttons.
        offset={{ bottom: TOAST_BOTTOM }}
        // In a window under 600px Sonner would stretch them from side to side.
        mobileOffset={{ bottom: TOAST_BOTTOM, left: 0, right: 0 }}
        style={{ "--width": "min(440px, 100vw - 32px)", fontFamily: "inherit" } as CSSProperties}
        // The words say that something worked.
        icons={{ loading: <Spinner />, error: <CircleAlert />, success: null }}
        toastOptions={{
          unstyled: true,
          classNames: {
            toast:
              "inset-x-0 mx-auto flex min-h-10 !w-fit max-w-[var(--width)] items-center gap-3 rounded-[10px] border border-line bg-raised px-3.5 py-2 text-control text-ink shadow-pop " +
              "has-[[data-button]]:pe-1.5 has-[[data-description]]:py-3 has-[[data-description]]:[&_[data-icon]]:self-start",
            content: "flex min-w-0 flex-col gap-0.5",
            title: "line-clamp-2 font-medium",
            description: "tabular line-clamp-2 text-caption text-ink-2",
            // Sonner centres its loader with position:absolute.
            icon: "relative grid h-[1lh] w-4 shrink-0 place-items-center text-ink-3 [&_svg]:size-4",
            error: "[&_[data-icon]]:text-danger",
            actionButton: TOAST_BUTTON + " text-accent-ink",
            cancelButton: TOAST_BUTTON + " text-ink-2",
          },
        }}
      />
    </div>
  );
}

const TOAST_BOTTOM = "var(--toast-bottom, 20px)";
const TOAST_BUTTON =
  "-my-1 h-7 shrink-0 rounded-[7px] px-2.5 text-control font-semibold transition-colors duration-[var(--dur-fast)] hover:bg-hover active:bg-press active:duration-0";

/* ------------------------------ Misc ------------------------------ */

export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-4 animate-spin text-ink-3", className)} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Nothing for half a second, then a spinner: work faster than that shows
 * nothing, so a screen that opens at once does not flicker.
 */
export function LateSpinner({ active = true, className }: { active?: boolean; className?: string }) {
  return useLate(active) ? <Spinner className={className} /> : null;
}

/** True once `active` has lasted long enough to be worth showing. */
function useLate(active: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setLate(true), 500);
    return () => {
      window.clearTimeout(timer);
      setLate(false);
    };
  }, [active]);
  return active && late;
}

/**
 * What could not be shown, why, and the ways on: the same in every screen,
 * pane and dialog. It takes the room the content would have had.
 */
export function LoadError({ title, error, onRetry, onClose, closeLabel, autoFocus, className, ...props }: Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  title?: string;
  error?: unknown;
  onRetry?: () => void;
  onClose?: () => void;
  /** "Close" unless said otherwise. */
  closeLabel?: string;
}) {
  return (
    <div role="alert" {...props} className={cn("grid h-full min-h-[200px] place-items-center px-8 py-6", className)}>
      <div className="flex max-w-[460px] flex-col items-center text-center">
        <CircleAlert className="size-5 text-danger" aria-hidden="true" />
        <p className="mt-3 text-balance text-body font-medium text-ink">{title ?? t("error.title")}</p>
        {!!error && <p className="selectable mt-1 whitespace-pre-line text-control text-ink-2">{errorMessage(error)}</p>}
        <div className="mt-4 flex gap-2">
          {onClose && <Button onClick={onClose}>{closeLabel ?? tr("actions-close")}</Button>}
          {onRetry && (
            <Button variant={onClose ? "primary" : undefined} autoFocus={autoFocus} onClick={onRetry}>
              {t("common.retry")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Shared single-field text prompt dialog (create/rename deck, profile, notetype). */
export function PromptDialog({
  open,
  title,
  initial,
  selectFrom = 0,
  confirm,
  label,
  hint,
  placeholder,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  initial: string;
  /** Where the selection starts when the field takes focus; the text before it is kept while typing. */
  selectFrom?: number;
  confirm: string;
  label: string;
  hint?: ReactNode;
  placeholder?: string;
  onClose: () => void;
  onSubmit: (value: string) => Promise<void> | void;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setValue(initial);
      setBusy(false);
    }
  }, [open, initial]);

  const submit = async () => {
    const trimmed = value.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      await onSubmit(trimmed);
      onClose();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && !busy && onClose()}
      title={title}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" disabled={!value.trim() || busy} onClick={() => void submit()}>
            {confirm}
          </Button>
        </>
      }
    >
      <TextField
        autoFocus
        value={value}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !isComposing(e.nativeEvent)) void submit();
        }}
        onFocus={(e) => e.target.setSelectionRange(selectFrom, e.target.value.length)}
        aria-label={label}
      />
      {hint && <p className="mt-2 text-caption text-ink-3">{hint}</p>}
    </Dialog>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  size = "md",
  stretch,
  className,
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (value: T) => void;
  label: string;
  size?: "sm" | "md";
  /** Fill the available width, options sharing it equally. */
  stretch?: boolean;
  className?: string;
}) {
  const activeIndex = Math.max(0, options.findIndex((o) => o.value === value));

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + (rtl ? -1 : 1) + options.length) % options.length;
    else if (e.key === "ArrowLeft") next = (idx + (rtl ? 1 : -1) + options.length) % options.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = options.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next].value);
    const parent = e.currentTarget.parentElement;
    parent?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      // As high as the fields and buttons beside it, 32px or 28.
      className={cn("shrink-0 bg-surface-3", size === "sm" ? "rounded-[7px] p-[2px]" : "rounded-[8px] p-[3px]", stretch ? "flex w-full" : "inline-flex", className)}
    >
      {options.map((option, idx) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={idx === activeIndex ? 0 : -1}
            title={option.title}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => onKeyDown(e, idx)}
            className={cn(
              "relative shrink-0 whitespace-nowrap rounded-[5px] font-medium transition-colors duration-[var(--dur-fast)]",
              size === "sm" ? "h-6 px-2.5 text-caption" : "h-[26px] px-3 text-control",
              stretch && "min-w-0 flex-1 truncate",
              selected ? "text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {/* A native segmented control moves its selection without travel. */}
            {selected && <span className="pointer-events-none absolute inset-0 rounded-[5px] bg-thumb shadow-thumb" />}
            <span className="relative z-10">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
