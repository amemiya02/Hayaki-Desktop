// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The formatting toolbar above the fields, with Anki's shortcuts. Buttons never
 * take focus, so the selection in the field stays where it was. It is one row:
 * the tools it has no room for are in "…", and open their popovers there.
 */
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Brackets,
  Check,
  ChevronDown,
  ChevronRight,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Mic,
  MoreHorizontal,
  Paperclip,
  RemoveFormatting,
  Sigma,
  SquareDashed,
  Subscript,
  Superscript,
  Underline,
} from "lucide-react";
import { Popover } from "radix-ui";
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cn, Tooltip } from "@/components/ui";
import { displayChord, withChord } from "@/lib/chord";
import { t, tr } from "@/lib/i18n";
import { te } from "@/lib/strings/editor";

import { RecordButton } from "./AudioRecorder";
import type { MathKind } from "./markup";
import { toolsThatFit } from "./toolbar-fit";

/** Colours offered for text and highlight. They are written into Card Content, so they are literal values. */
export const TEXT_COLOURS = ["#000000", "#c92a2a", "#e8590c", "#2b8a3e", "#0b7285", "#1864ab", "#5f3dc4", "#a61e4d", "#868e96"];
export const HIGHLIGHT_COLOURS = ["#ffec99", "#ffd8a8", "#ffc9c9", "#b2f2bb", "#99e9f2", "#a5d8ff", "#d0bfff", "#fcc2d7", "#e9ecef"];

export type ColourKind = "text" | "highlight";

export interface ToolbarProps {
  active: ReadonlySet<string>;
  /** False when the focused input is HTML source, where formatting commands do not apply. */
  richTarget: boolean;
  onCommand: (command: string, value?: string) => void;
  onCloze: (increment: boolean) => void;
  onMath: (kind: MathKind) => void;
  onAttach: () => void;
  colours: Record<ColourKind, string>;
  onColour: (kind: ColourKind, colour: string) => void;
  colourOpen: ColourKind | null;
  onColourOpen: (kind: ColourKind | null) => void;
  clozeEnabled: boolean;
}

function ToolButton({
  label,
  shortcut,
  pressed,
  disabled,
  onClick,
  children,
  className,
}: {
  label: string;
  shortcut?: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Tooltip content={withChord(label, shortcut)}>
      <button
        type="button"
        tabIndex={-1}
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
        className={cn(
          "grid h-7 min-w-7 place-items-center rounded-[7px] px-1 text-ink-2 transition-colors duration-[var(--dur-fast)]",
          "hover:bg-sidebar-hover hover:text-ink disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4",
          pressed && "bg-accent-soft text-accent-ink hover:bg-accent-soft hover:text-accent-ink",
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

const popoverSurface =
  "z-50 rounded-[10px] border border-line bg-raised p-1.5 shadow-pop data-[state=open]:animate-[pop-in_120ms_var(--ease-out)]";

/** A popover that leaves focus, and so the selection, in the field. */
function ToolPopover({
  open,
  onOpenChange,
  trigger,
  children,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger: ReactNode;
  children: ReactNode;
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Anchor asChild>{trigger}</Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={8}
          onMouseDown={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          className={popoverSurface}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function MenuRow({
  label,
  shortcut,
  onClick,
  icon,
  pressed,
  disabled,
  opens,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  icon: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  /** Its popover follows, so the row ends in a chevron. */
  opens?: boolean;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="flex h-8 w-full items-center gap-2.5 rounded-[6px] px-2.5 text-start text-control text-ink hover:bg-accent-soft disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4 [&_svg]:text-ink-2"
    >
      {icon}
      <span className="flex-1">{label}</span>
      {pressed && <Check aria-hidden />}
      {shortcut && <span className={cn("tabular text-caption text-ink-3", !pressed && "ps-6")}>{displayChord(shortcut)}</span>}
      {opens && <ChevronRight aria-hidden className="rtl:rotate-180" />}
    </button>
  );
}

function ColourControl({
  kind,
  colour,
  open,
  onOpen,
  onColour,
  disabled,
}: {
  kind: ColourKind;
  colour: string;
  open: boolean;
  onOpen: (open: boolean) => void;
  onColour: (colour: string) => void;
  disabled: boolean;
}) {
  const custom = useRef<HTMLInputElement>(null);
  const label = kind === "text" ? tr("editing-text-color") : tr("editing-text-highlight-color");
  const swatches = kind === "text" ? TEXT_COLOURS : HIGHLIGHT_COLOURS;
  return (
    <ToolPopover
      open={open}
      onOpenChange={onOpen}
      trigger={
        <div className="flex items-center">
          <ToolButton
            label={label}
            shortcut={kind === "text" ? "F7" : undefined}
            disabled={disabled}
            onClick={() => onColour(colour)}
            className="rounded-e-none pe-0.5"
          >
            <span className="relative grid place-items-center">
              {kind === "text" ? <Baseline /> : <Highlighter />}
              <span aria-hidden className="absolute -bottom-1 h-[3px] w-4 rounded-full" style={{ background: colour }} />
            </span>
          </ToolButton>
          <ToolButton
            label={tr("editing-change-color")}
            shortcut={kind === "text" ? "F8" : undefined}
            disabled={disabled}
            pressed={open}
            onClick={() => onOpen(!open)}
            className="min-w-4 rounded-s-none px-0 [&_svg]:size-3"
          >
            <ChevronDown />
          </ToolButton>
        </div>
      }
    >
      <div role="group" aria-label={label} className="grid grid-cols-5 gap-1.5 p-1">
        {swatches.map((swatch) => (
          <button
            key={swatch}
            type="button"
            tabIndex={-1}
            aria-label={swatch}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onColour(swatch);
              onOpen(false);
            }}
            className={cn(
              "size-6 rounded-full border border-line-strong transition-transform duration-[var(--dur-fast)] hover:scale-110",
              swatch === colour && "ring-2 ring-accent ring-offset-2 ring-offset-raised",
            )}
            style={{ background: swatch }}
          />
        ))}
        <label
          className="relative grid size-6 cursor-default place-items-center overflow-hidden rounded-full border border-dashed border-line-strong text-ink-3 hover:text-ink"
          title={te("colourCustom")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => custom.current?.click()}
        >
          <span aria-hidden className="text-body leading-none">+</span>
          <input
            ref={custom}
            type="color"
            tabIndex={-1}
            aria-label={te("colourCustom")}
            defaultValue={colour}
            className="absolute inset-0 opacity-0"
            onChange={(e) => onColour(e.target.value)}
          />
        </label>
      </div>
    </ToolPopover>
  );
}

/** The tools that come and go as one, in the groups the dividers show. */
const GROUPS = [
  ["basic", "script"],
  ["text", "highlight", "clear"],
  ["lists", "alignment"],
  ["cloze", "clozeAgain", "equations", "attach", "record"],
] as const;
type Unit = (typeof GROUPS)[number][number];

interface Tool {
  label: string;
  icon: ReactNode;
  shortcut?: string;
  pressed?: boolean;
  disabled?: boolean;
  /** Without it, the tool is the unit's own control and opens a popover. */
  onClick?: () => void;
}

export function EditorToolbar({
  active,
  richTarget,
  onCommand,
  onCloze,
  onMath,
  onAttach,
  colours,
  onColour,
  colourOpen,
  onColourOpen,
  clozeEnabled,
}: ToolbarProps) {
  const off = !richTarget;
  const command = (name: string, label: string, shortcut: string, icon: ReactNode): Tool => ({
    label: tr(label),
    shortcut,
    icon,
    pressed: active.has(name),
    disabled: off,
    onClick: () => onCommand(name),
  });
  const colour = (kind: ColourKind) => (
    <ColourControl
      kind={kind}
      colour={colours[kind]}
      open={colourOpen === kind}
      onOpen={(open) => onColourOpen(open ? kind : null)}
      onColour={(c) => onColour(kind, c)}
      disabled={off}
    />
  );
  const units: Record<Unit, { tools: Tool[]; control?: ReactNode }> = {
    basic: {
      tools: [
        command("bold", "editing-bold-text", "Ctrl+B", <Bold />),
        command("italic", "editing-italic-text", "Ctrl+I", <Italic />),
        command("underline", "editing-underline-text", "Ctrl+U", <Underline />),
      ],
    },
    script: {
      tools: [
        command("superscript", "editing-superscript", "Ctrl+Shift+=", <Superscript />),
        command("subscript", "editing-subscript", "Ctrl+=", <Subscript />),
      ],
    },
    text: { tools: [{ label: tr("editing-text-color"), icon: <Baseline />, disabled: off }], control: colour("text") },
    highlight: { tools: [{ label: tr("editing-text-highlight-color"), icon: <Highlighter />, disabled: off }], control: colour("highlight") },
    clear: { tools: [{ label: tr("editing-remove-formatting"), shortcut: "Ctrl+R", icon: <RemoveFormatting />, disabled: off, onClick: () => onCommand("removeFormat") }] },
    lists: {
      tools: [
        command("insertUnorderedList", "editing-unordered-list", "Ctrl+,", <List />),
        command("insertOrderedList", "editing-ordered-list", "Ctrl+.", <ListOrdered />),
      ],
    },
    alignment: { tools: [{ label: tr("editing-alignment"), icon: <AlignLeft />, disabled: off }], control: <AlignmentControl disabled={off} active={active} onCommand={onCommand} /> },
    cloze: { tools: [{ label: tr("editing-cloze-deletion"), shortcut: "Ctrl+Shift+C", icon: <Brackets />, disabled: !clozeEnabled, onClick: () => onCloze(true) }] },
    clozeAgain: { tools: [{ label: tr("editing-cloze-deletion-repeat"), shortcut: "Ctrl+Alt+Shift+C", icon: <SquareDashed />, disabled: !clozeEnabled, onClick: () => onCloze(false) }] },
    equations: { tools: [{ label: tr("editing-equations"), icon: <Sigma /> }], control: <EquationsControl onMath={onMath} /> },
    attach: { tools: [{ label: tr("editing-attach-picturesaudiovideo"), shortcut: "F3", icon: <Paperclip />, onClick: onAttach }] },
    record: { tools: [{ label: tr("editing-record-audio"), shortcut: "F5", icon: <Mic /> }], control: <RecordButton /> },
  };

  // What stays longest as the row narrows. Highlight gives way to Cloze where Cloze can be used.
  const first: Unit[] = clozeEnabled ? ["basic", "text", "cloze", "highlight"] : ["basic", "text", "highlight", "cloze"];
  const order = [...first, ...GROUPS.flat().filter((unit) => !first.includes(unit))];
  const [count, setCount] = useState(order.length);
  const [moreOpen, setMoreOpen] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const unitElement = (unit: Unit) => row.current!.querySelector<HTMLElement>(`[data-unit=${unit}]`)!;
  useLayoutEffect(() => {
    const measure = () => {
      const widths = Object.fromEntries(order.map((unit) => [unit, unitElement(unit).offsetWidth])) as Record<Unit, number>;
      setCount(toolsThatFit(GROUPS, order, widths, row.current!.clientWidth));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row.current!);
    return () => observer.disconnect();
  }, [clozeEnabled]);
  const shown = new Set(order.slice(0, count));
  const rest = GROUPS.map((group) => group.filter((unit) => !shown.has(unit))).filter((group) => group.length > 0);

  return (
    <div ref={row} role="toolbar" aria-label={te("format")} className="relative flex h-7 items-center">
      {GROUPS.map((group, i) => (
        <Fragment key={i}>
          {group.some((unit) => shown.has(unit)) && GROUPS.slice(0, i).some((before) => before.some((unit) => shown.has(unit))) && (
            <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />
          )}
          {group.map((unit) => (
            // A tool without room stays, unseen, where "…" is: its popover opens there, and a recording goes on.
            <div key={unit} data-unit={unit} className={cn("flex shrink-0", !shown.has(unit) && "invisible absolute end-0 top-0")}>
              {units[unit].control ??
                units[unit].tools.map(({ label, icon, onClick, ...tool }) => (
                  <ToolButton key={label} label={label} {...tool} onClick={onClick!}>
                    {icon}
                  </ToolButton>
                ))}
            </div>
          ))}
        </Fragment>
      ))}
      {rest.length > 0 && (
        <ToolPopover
          open={moreOpen}
          onOpenChange={setMoreOpen}
          trigger={
            <span className="ms-auto inline-flex">
              <PopoverButton label={t("study.more")}>
                <MoreHorizontal />
              </PopoverButton>
            </span>
          }
        >
          <div className="min-w-[230px]">
            {rest.map((group, i) => (
              <Fragment key={group[0]}>
                {i > 0 && <div role="separator" className="my-1 h-px bg-line" />}
                {group.flatMap((unit) =>
                  units[unit].tools.map(({ onClick, ...tool }) => (
                    <MenuRow
                      key={tool.label}
                      {...tool}
                      opens={!onClick && !tool.shortcut}
                      onClick={() => {
                        setMoreOpen(false);
                        if (onClick) onClick();
                        else [...unitElement(unit).querySelectorAll("button")].at(-1)!.click();
                      }}
                    />
                  )),
                )}
              </Fragment>
            ))}
          </div>
        </ToolPopover>
      )}
    </div>
  );
}

/** A tool that opens a popover beside it. */
function PopoverButton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Popover.Trigger asChild>
      <button
        type="button"
        tabIndex={-1}
        aria-label={label}
        title={label}
        onMouseDown={(e) => e.preventDefault()}
        className="grid h-7 min-w-7 place-items-center rounded-[7px] px-1 text-ink-2 hover:bg-sidebar-hover hover:text-ink data-[state=open]:bg-accent-soft data-[state=open]:text-accent-ink [&_svg]:size-4"
      >
        {children}
      </button>
    </Popover.Trigger>
  );
}

function EquationsControl({ onMath }: { onMath: (kind: MathKind) => void }) {
  return (
    <ToolPopover
      trigger={
        <span className="inline-flex">
          <PopoverButton label={tr("editing-equations")}>
            <Sigma />
          </PopoverButton>
        </span>
      }
    >
      <div className="min-w-[230px]">
        <Popover.Close asChild>
          <div>
            <MenuRow label={tr("editing-mathjax-inline")} shortcut="Ctrl+M, M" onClick={() => onMath("inline")} icon={<Sigma />} />
            <MenuRow label={tr("editing-mathjax-block")} shortcut="Ctrl+M, E" onClick={() => onMath("block")} icon={<Sigma />} />
            <MenuRow label={tr("editing-mathjax-chemistry")} shortcut="Ctrl+M, C" onClick={() => onMath("chemistry")} icon={<Sigma />} />
            <div role="separator" className="my-1 h-px bg-line" />
            <MenuRow label={tr("editing-latex")} shortcut="Ctrl+T, T" onClick={() => onMath("latex")} icon={<Sigma />} />
            <MenuRow label={tr("editing-latex-equation")} shortcut="Ctrl+T, E" onClick={() => onMath("latexEquation")} icon={<Sigma />} />
            <MenuRow label={tr("editing-latex-math-env")} shortcut="Ctrl+T, M" onClick={() => onMath("latexMathEnv")} icon={<Sigma />} />
          </div>
        </Popover.Close>
      </div>
    </ToolPopover>
  );
}

function AlignmentControl({
  disabled,
  active,
  onCommand,
}: {
  disabled: boolean;
  active: ReadonlySet<string>;
  onCommand: (command: string) => void;
}) {
  const current = active.has("justifyCenter")
    ? AlignCenter
    : active.has("justifyRight")
      ? AlignRight
      : active.has("justifyFull")
        ? AlignJustify
        : AlignLeft;
  const Icon = current;
  return (
    <ToolPopover
      trigger={
        <span className="inline-flex">
          <Popover.Trigger asChild disabled={disabled}>
            <button
              type="button"
              tabIndex={-1}
              aria-label={tr("editing-alignment")}
              title={tr("editing-alignment")}
              onMouseDown={(e) => e.preventDefault()}
              className="flex h-7 items-center gap-0.5 rounded-[7px] px-1 text-ink-2 hover:bg-sidebar-hover hover:text-ink disabled:pointer-events-none disabled:opacity-40 data-[state=open]:bg-accent-soft data-[state=open]:text-accent-ink [&_svg]:size-4"
            >
              <Icon />
              <ChevronDown className="!size-3" />
            </button>
          </Popover.Trigger>
        </span>
      }
    >
      <Popover.Close asChild>
        <div className="min-w-[210px]">
          <MenuRow label={tr("editing-align-left")} onClick={() => onCommand("justifyLeft")} icon={<AlignLeft />} />
          <MenuRow label={tr("editing-center")} onClick={() => onCommand("justifyCenter")} icon={<AlignCenter />} />
          <MenuRow label={tr("editing-align-right")} onClick={() => onCommand("justifyRight")} icon={<AlignRight />} />
          <MenuRow label={tr("editing-justify")} onClick={() => onCommand("justifyFull")} icon={<AlignJustify />} />
          <div className="my-1 h-px bg-line" />
          <MenuRow label={tr("editing-outdent")} shortcut="Ctrl+Shift+," onClick={() => onCommand("outdent")} icon={<IndentDecrease />} />
          <MenuRow label={tr("editing-indent")} shortcut="Ctrl+Shift+." onClick={() => onCommand("indent")} icon={<IndentIncrease />} />
        </div>
      </Popover.Close>
    </ToolPopover>
  );
}
