// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The grouped rows and compact controls the Deck options screen is built from. */
import { AlertTriangle, Globe, Info, RotateCcw } from "lucide-react";
import { Popover } from "radix-ui";
import { useState, type ReactNode } from "react";

import { cn, IconButton, Segmented, TextField, Tooltip } from "@/components/ui";
import { isComposing } from "@/lib/dom";
import { tr } from "@/lib/i18n";
import { td } from "@/lib/strings/deck-options";

import { helpBlocks, type HelpRun } from "./help-text";
import { stepsToString, stringToSteps } from "./steps";
import type { Warning } from "./warnings";

/* ------------------------------ Layout ------------------------------ */

export function Section({ id, title, children, footer }: { id: string; title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6 pt-8 first:pt-0">
      <h2 id={`${id}-title`} tabIndex={-1} className="mb-2.5 px-1 text-control font-semibold text-ink-2">
        {title}
      </h2>
      <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-surface">{children}</div>
      {footer}
    </section>
  );
}

export interface RowProps {
  label: ReactNode;
  /** Plain-text name, for the help button and the control's accessible name. */
  name: string;
  help?: string;
  /** The option applies to the whole collection, not only this preset. */
  global?: boolean;
  messages?: (Warning | null | undefined)[];
  /** Shows a restore button when the value differs from Anki's default. */
  onRestore?: () => void;
  children?: ReactNode;
  /** Content shown under the row, full width. */
  below?: ReactNode;
  id?: string;
}

export function Row({ label, name, help, global, messages, onRestore, children, below, id }: RowProps) {
  const shown = (messages ?? []).filter((m): m is Warning => !!m);
  return (
    <div>
      <div className="flex min-h-[52px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
        <div className="flex min-w-[150px] flex-1 items-center gap-1.5">
          {typeof label === "string" ? (
            <label htmlFor={id} className="text-control text-ink">
              {label}
            </label>
          ) : (
            <div className="text-control text-ink">{label}</div>
          )}
          {global && <GlobalMark />}
          {help && <HelpButton title={name} text={help} />}
        </div>
        {(children || onRestore) && (
          <div className="ml-auto flex items-center gap-1.5">
            {onRestore && (
              <IconButton label={tr("deck-config-revert-button-tooltip")} size="sm" onClick={onRestore} className="text-ink-3">
                <RotateCcw />
              </IconButton>
            )}
            {children}
          </div>
        )}
      </div>
      {below && <div className="px-4 pb-3">{below}</div>}
      {shown.length > 0 && (
        <div className="space-y-1.5 px-4 pb-3" aria-live="polite">
          {shown.map((m) => (
            <Message key={m.key} warning={m} />
          ))}
        </div>
      )}
    </div>
  );
}

export function Message({ warning }: { warning: Warning }) {
  const Icon = warning.level === "info" ? Info : AlertTriangle;
  return (
    <div className={cn("flex items-start gap-2 text-caption leading-snug", warning.level === "info" ? "text-ink-2" : "text-danger")}>
      <Icon className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      <HelpText text={warning.text ?? tr(warning.key, warning.args)} />
    </div>
  );
}

export function GlobalMark() {
  return (
    <Tooltip content={tr("deck-config-affects-entire-collection")}>
      <span tabIndex={0} aria-label={tr("deck-config-affects-entire-collection")} className="inline-grid size-5 place-items-center rounded-[5px] text-ink-3">
        <Globe className="size-3.5" />
      </span>
    </Tooltip>
  );
}

/** Anki's help in paragraphs and lists. It takes its size and colour from what holds it. */
export function HelpText({ text }: { text: string }) {
  const draw = (runs: HelpRun[]) =>
    runs.map(({ text, mark }, i) =>
      mark === "name" ? (
        <code key={i} className="rounded-[5px] bg-surface-3 box-decoration-clone px-1 py-px font-sans text-ink">
          {text}
        </code>
      ) : mark ? (
        <strong key={i} className="font-semibold text-ink">
          {text}
        </strong>
      ) : (
        text
      ),
    );
  return (
    <div className="space-y-2">
      {helpBlocks(text).map(({ list, parts }, i) => {
        if (!list) return <p key={i}>{draw(parts[0])}</p>;
        const List = list === "numbers" ? "ol" : "ul";
        return (
          <List key={i} className={cn("space-y-1 ps-4 marker:text-ink-3", list === "numbers" ? "list-decimal" : "list-disc")}>
            {parts.map((part, j) => (
              <li key={j}>{draw(part)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}

export function HelpButton({ title, text }: { title: string; text: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={td("about", { setting: title })}
          className="inline-grid size-5 place-items-center rounded-full text-ink-3 transition-colors duration-[var(--dur-fast)] hover:bg-sidebar-hover hover:text-ink"
        >
          <Info className="size-3.5" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={16}
          // It has the focus and is what scrolls, so the arrow keys read a long text.
          className="selectable z-50 max-h-[min(50vh,var(--radix-popover-content-available-height))] w-[360px] max-w-[calc(100vw-32px)] overflow-y-auto overscroll-contain rounded-[10px] border border-line bg-raised p-4 text-control leading-[1.55] text-ink-2 shadow-pop outline-none data-[state=open]:animate-pop-in"
        >
          <h3 className="mb-1.5 font-semibold text-ink">{title}</h3>
          <HelpText text={text} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/* ------------------------------ Controls ------------------------------ */

// Shared controls from ui.tsx; Deck options re-exports them to keep imports stable.
export { ChoiceField as SelectField, NumberField, Switch, type Choice, type NumberFieldProps } from "@/components/ui";

/** Learning steps typed as "1m 10m 1d"; parsed on blur exactly as Anki does. */
export function StepsField({ value, onChange, label, id }: { value: number[]; onChange: (v: number[]) => void; label: string; id?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null) onChange(stringToSteps(draft));
    setDraft(null);
  };
  return (
    <TextField
      id={id}
      aria-label={label}
      spellCheck={false}
      value={draft ?? stepsToString(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && !isComposing(e.nativeEvent) && commit()}
      className="tabular w-[200px]"
    />
  );
}

/** A compact segmented control, for the limit tabs and easy days. */
export function MiniSegmented({
  value,
  options,
  onChange,
  label,
}: {
  value: number;
  options: string[];
  onChange: (index: number) => void;
  label: string;
}) {
  return (
    <Segmented
      size="sm"
      label={label}
      value={String(value)}
      onChange={(v) => onChange(Number(v))}
      options={options.map((opt, index) => ({ value: String(index), label: opt }))}
    />
  );
}
