// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Hayaki's base controls, built on Radix primitives with the app's tokens. */
import { clsx, type ClassValue } from "clsx";
import { Check, ChevronDown, ChevronRight, ChevronUp, CircleAlert, X } from "lucide-react";
import { DropdownMenu, Dialog as RadixDialog, Select, Tooltip as RadixTooltip } from "radix-ui";
import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type ComponentProps, type HTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes, type ReactNode } from "react";
import { toast, Toaster } from "sonner";
import { extendTailwindMerge } from "tailwind-merge";

import { displayChord } from "@/lib/chord";
import { errorMessage, isComposing } from "@/lib/dom";
import { t, tr } from "@/lib/i18n";
import { reportUnhandled } from "@/lib/unhandled";

import { clampTo, parseNumber, placesOf, stepFrom } from "./number-field";

/** The app's own scale names, so `cn` keeps a size and a colour side by side. */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["micro", "caption", "control", "body", "title", "heading", "headline", "display"],
      shadow: ["card", "primary", "pop", "thumb", "knob", "ring", "ring-danger", "ring-inset"],
      animate: ["fade-in", "pop-in", "dialog-in", "rise-in", "rise-quick"],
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
  "transition-[background-color,border-color,color,box-shadow,transform,opacity] duration-[var(--dur-fast)] ease-standard " +
  "disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-accent shadow-primary hover:bg-accent-hover",
  secondary: "bg-surface text-ink border border-line hover:bg-surface-2 hover:border-line-strong",
  ghost: "text-ink-2 hover:bg-sidebar-hover hover:text-ink",
  danger: "bg-danger text-on-danger shadow-primary hover:opacity-90",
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

export const IconButton = forwardRef<HTMLButtonElement, ButtonProps & { label: string }>(function IconButton(
  { label, className, size = "md", variant = "ghost", ...props },
  ref,
) {
  const box = size === "sm" ? "size-7" : size === "lg" ? "size-10" : "size-8";
  return (
    <Tooltip content={label}>
      <Button
        ref={ref}
        aria-label={label}
        variant={variant}
        size={size}
        className={cn(box, "px-0", className)}
        {...props}
      />
    </Tooltip>
  );
});

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] border border-line px-1",
        "font-sans text-micro font-medium text-ink-3 bg-surface-2",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

/** A Kbd inside a primary button. */
export const onAccentKbd = "border-transparent bg-[color-mix(in_oklab,var(--on-accent)_18%,transparent)] text-on-accent";

/* ------------------------------ Tooltip ------------------------------ */

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <RadixTooltip.Provider delayDuration={500} skipDelayDuration={200}>
      {children}
    </RadixTooltip.Provider>
  );
}

export function Tooltip({ content, children, side = "bottom" }: { content: ReactNode; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <RadixTooltip.Root>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={6}
          className="z-50 rounded-[6px] bg-ink px-2 py-1 text-caption font-medium text-bg shadow-pop data-[state=delayed-open]:animate-pop-in"
        >
          {content}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}

/* ------------------------------ Fields ------------------------------ */

/** The field look, shared by inputs, selects and other one-line controls. */
export const fieldClass =
  "h-8 w-full rounded-[8px] border border-line bg-surface px-2.5 text-control text-ink " +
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
 * A pop-up of a few choices, as wide as the one chosen. `SelectField` is for
 * lists that may run to hundreds, which this one would draw in full.
 */
export function ChoiceField<T extends string | number>({
  value,
  choices,
  onChange,
  label,
  id,
  disabled,
}: {
  value: T;
  choices: Choice<T>[];
  onChange: (value: T) => void;
  label: string;
  id?: string;
  disabled?: boolean;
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
        className={cn(
          "inline-flex h-8 w-fit min-w-[160px] max-w-[min(320px,100%)] items-center justify-between gap-2 rounded-[8px] border border-line bg-surface px-2.5 text-start text-control text-ink outline-none",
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
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          align="end"
          className="z-50 max-h-[var(--radix-select-content-available-height)] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[10px] border border-line bg-raised p-1 shadow-pop data-[state=open]:animate-pop-in"
        >
          <Select.ScrollUpButton className="grid h-5 place-items-center text-ink-3">
            <ChevronUp className="size-3.5" />
          </Select.ScrollUpButton>
          <Select.Viewport>
            {choices.map((choice, index) => (
              <Select.Item key={index} value={String(index)} disabled={choice.disabled} className={cn(menuItemClass, "h-auto min-h-8 py-1.5")}>
                <span className="size-4 shrink-0">
                  <Select.ItemIndicator>
                    <Check />
                  </Select.ItemIndicator>
                </span>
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
  onFocus?: () => void;
}

/**
 * A spin box like Anki's: type a number and it commits on blur or Enter,
 * clamped to its range; the arrow keys and the steppers move one step, ten
 * with Shift (PageUp and PageDown too). Figures are tabular so values do not
 * shift as they change.
 */
export function NumberField({ value, onChange, label, id, min = 0, max = 9999, step = 1, percentage, unit = percentage ? "%" : undefined, disabled, onFocus }: NumberFieldProps) {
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
          "transition-colors duration-[var(--dur-fast)] hover:bg-surface-3 hover:text-ink active:bg-line",
          "disabled:pointer-events-none disabled:opacity-40",
        )}
      >
        {direction === 1 ? <ChevronUp className="size-3.5" strokeWidth={2.25} /> : <ChevronDown className="size-3.5" strokeWidth={2.25} />}
      </button>
    );
  };

  return (
    // A label, so a click anywhere in the field but its steppers reaches the input.
    <label
      className={cn(
        "flex h-8 w-fit shrink-0 items-center gap-1.5 rounded-[8px] border border-line bg-surface pe-1 text-control text-ink transition-[border-color,box-shadow] duration-[var(--dur-fast)]",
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
        className="tabular h-full w-16 min-w-0 bg-transparent ps-2.5 text-end outline-none focus-visible:outline-none"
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
        {checked && <Check aria-hidden strokeWidth={3} className="pointer-events-none absolute size-3 text-on-accent" />}
      </span>
      <span className="min-w-0">{children}</span>
    </label>
  );
}

/* ------------------------------ Menus ------------------------------ */

export const Menu = DropdownMenu.Root;
export const MenuTrigger = DropdownMenu.Trigger;

/** A menu taller than the room it has scrolls, with its first and last items clear of the edge. */
export const menuSurface =
  "z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-[200px] overflow-y-auto overscroll-contain scroll-py-1 " +
  "rounded-[10px] border border-line bg-raised p-1 shadow-pop data-[state=open]:animate-pop-in";

/**
 * For a menu that has closed: the focus goes back to where it was, unless what
 * the item opened has it already. An `autoFocus` field takes it before its
 * dialog's focus trap listens, so the trap would not bring it back.
 */
export function keepFocusTaken(event: Event): void {
  if (document.activeElement !== document.body) event.preventDefault();
}

export function MenuContent({ children, align = "end", side }: { children: ReactNode; align?: "start" | "end" | "center"; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align={align}
        side={side}
        sideOffset={6}
        collisionPadding={8}
        onCloseAutoFocus={keepFocusTaken}
        className={menuSurface}
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

export const menuItemClass =
  "relative flex h-8 cursor-default select-none items-center gap-2.5 rounded-[6px] px-2.5 text-control text-ink outline-none " +
  "data-[highlighted]:bg-accent-soft data-[disabled]:opacity-40 [&_svg]:size-4 [&_svg]:text-ink-2";

export function MenuShortcut({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("tabular ms-auto ps-6 text-caption text-ink-3", className)}>{typeof children === "string" ? displayChord(children) : children}</span>;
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

/**
 * A toggle row. Its check stands where other rows have their icon; a row with
 * an `icon` of its own has it before the shortcut. Either way the check keeps
 * its room while off, and text and shortcuts line up with the plain items'.
 */
export function MenuCheckItem({
  children,
  checked,
  onSelect,
  shortcut,
  icon,
}: {
  children: ReactNode;
  checked: boolean;
  onSelect: () => void;
  shortcut?: string;
  icon?: ReactNode;
}) {
  const check = (
    <span className={cn("size-4 shrink-0", icon && "ms-auto")}>
      <DropdownMenu.ItemIndicator>
        <Check />
      </DropdownMenu.ItemIndicator>
    </span>
  );
  return (
    <DropdownMenu.CheckboxItem checked={checked} onSelect={onSelect} className={menuItemClass}>
      {icon ?? check}
      {children}
      {icon && check}
      {shortcut && <MenuShortcut className={icon ? "ms-0 ps-0" : undefined}>{shortcut}</MenuShortcut>}
    </DropdownMenu.CheckboxItem>
  );
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="my-1 h-px bg-line" />;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <DropdownMenu.Label className="px-2.5 pb-1 pt-1.5 text-caption font-medium text-ink-3">{children}</DropdownMenu.Label>;
}

export function SubMenu({ label, icon, children }: { label: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger className={cn(menuItemClass, "data-[state=open]:bg-accent-soft")}>
        {icon}
        {label}
        <ChevronRight className="ms-auto rtl:rotate-180" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent sideOffset={4} collisionPadding={8} className={menuSurface}>
          {children}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}

/* ------------------------------ Dialogs ------------------------------ */

/**
 * A dialog opens with focus on its first real control, never on the close
 * button: an explicit `autoFocus` or `data-autofocus` wins, then the first
 * field, then the primary action.
 */
function focusFirstControl(event: Event): void {
  const content = event.currentTarget as HTMLElement | null;
  if (!content) return;
  const pick =
    content.querySelector<HTMLElement>("[data-autofocus], [autofocus]") ??
    content.querySelector<HTMLElement>(
      "input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), [role=radio][aria-checked=true], [contenteditable=true]",
    ) ??
    content.querySelector<HTMLElement>("[data-dialog-footer] button:last-of-type:not([disabled])");
  // Content that is still loading has no control yet: hold focus on the dialog
  // itself rather than the close button.
  event.preventDefault();
  (pick ?? content).focus();
}

/** What has the focus; for an item of a menu, which closes, the button the menu hangs from. */
function focusOwner(): Element | null {
  let owner = document.activeElement;
  for (let menu = owner?.closest("[role=menu]"); menu; menu = owner?.closest("[role=menu]")) {
    owner = document.getElementById(menu.getAttribute("aria-labelledby") ?? "");
  }
  return owner;
}

/**
 * The content of a dialog. It opens on its first control, and what had the
 * focus before gets it back. A page worked by keys marks what hears them with
 * `data-focus-home`: focus goes there when nothing else can take it, and never
 * to a button of that page, which the next Space or Enter would press again.
 */
function ModalContent(props: Omit<ComponentProps<typeof RadixDialog.Content>, "onOpenAutoFocus" | "onCloseAutoFocus">) {
  // Read while rendering: an `autoFocus` field has the focus before any effect runs.
  const [before] = useState(focusOwner);
  return (
    <RadixDialog.Content
      {...props}
      onOpenAutoFocus={focusFirstControl}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        // Another dialog may have opened and taken it.
        if (document.activeElement !== document.body) return;
        const home = document.querySelector<HTMLElement>("[data-focus-home]");
        if (before instanceof HTMLElement && !(home && before instanceof HTMLButtonElement)) before.focus();
        if (document.activeElement === document.body) home?.focus({ preventScroll: true });
      }}
    />
  );
}

export const scrimClass = "fixed inset-0 z-40 bg-[var(--scrim)] backdrop-blur-[2px] data-[state=open]:animate-fade-in";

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
        <RadixDialog.Overlay className={scrimClass} />
        <ModalContent
          style={{ width }}
          className={cn(
            "fixed left-1/2 top-1/2 z-50 max-h-[86vh] max-w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2",
            "flex flex-col rounded-[14px] border border-line bg-raised shadow-pop outline-none",
            "data-[state=open]:animate-dialog-in",
          )}
        >
          <div className="flex items-start gap-3 px-5 pb-2 pt-5">
            <div className="min-w-0 flex-1">
              <RadixDialog.Title className="text-title font-semibold text-ink">{title}</RadixDialog.Title>
              {description ? (
                <RadixDialog.Description className="mt-1.5 text-control text-ink-2">{description}</RadixDialog.Description>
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
        <RadixDialog.Overlay className={cn(scrimClass, !late && "opacity-0")} />
        <ModalContent
          className={cn(
            "fixed left-1/2 top-1/2 z-50 flex w-[360px] max-w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 items-start gap-3",
            "rounded-[14px] border border-line bg-raised px-5 py-4 shadow-pop outline-none",
            !late && "opacity-0",
          )}
        >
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

/** Sonner, unstyled and dressed in the app's tokens (one floating surface, Pop). */
export function AppToaster() {
  useEffect(() => reportUnhandled(), []);
  return (
    <Toaster
      position="bottom-center"
      gap={8}
      // Sonner centres its loader with position:absolute, so the icon slot is `relative`.
      icons={{ loading: <Spinner className="text-accent" /> }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "group flex w-[var(--width)] items-start gap-3 rounded-[10px] border border-line bg-raised px-4 py-3 text-control text-ink shadow-pop",
          content: "flex min-w-0 flex-1 flex-col gap-0.5",
          title: "font-medium text-ink",
          description: "text-caption tabular-nums text-ink-2",
          icon: "relative flex h-[1lh] w-4 shrink-0 items-center justify-center text-ink-2 [&_svg]:size-4",
          success: "[&_[data-icon]]:text-due",
          error: "[&_[data-icon]]:text-danger",
          warning: "[&_[data-icon]]:text-hard",
          actionButton:
            "h-7 shrink-0 self-center rounded-[7px] px-2.5 text-control font-medium text-accent-ink transition-colors duration-[var(--dur-fast)] hover:bg-accent-soft",
          cancelButton:
            "h-7 shrink-0 self-center rounded-[7px] px-2.5 text-control font-medium text-ink-2 transition-colors duration-[var(--dur-fast)] hover:bg-sidebar-hover",
        },
      }}
    />
  );
}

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
  options: { value: T; label: string; title?: string }[];
  onChange: (value: T) => void;
  label: string;
  size?: "sm" | "md";
  /** Fill the available width, options sharing it equally. */
  stretch?: boolean;
  className?: string;
}) {
  const activeIndex = Math.max(0, options.findIndex((o) => o.value === value));

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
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
      className={cn("shrink-0 rounded-[9px] bg-surface-3 p-[3px]", stretch ? "flex w-full" : "inline-flex", className)}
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
              "relative shrink-0 whitespace-nowrap rounded-[7px] font-medium transition-colors duration-[var(--dur-fast)]",
              size === "sm" ? "h-6 px-2.5 text-caption" : "h-7 px-3 text-control",
              stretch && "min-w-0 flex-1 truncate",
              selected ? "text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {/* A native segmented control moves its selection without travel. */}
            {selected && <span className="pointer-events-none absolute inset-0 rounded-[7px] bg-thumb shadow-thumb" />}
            <span className="relative z-10">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
