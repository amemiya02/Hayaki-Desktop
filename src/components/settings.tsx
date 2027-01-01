// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Groups of rows (DESIGN.md › Cards / Containers): the one form of every
 * setting, on a page, in the Settings window and in a dialog.
 */
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { t } from "@/lib/i18n";

import { Keys } from "./keys";
import { Button, cn } from "./ui";

/** The box of a group on a page or in the Settings window. Its rows are inset by `--row-inset`; what fills one to the edge has the box's corners, less its border, by `--row-corner`. */
export const groupBox = "overflow-hidden rounded-[12px] border border-line bg-group [--row-corner:11px] [--row-inset:16px]";
/** The heading over a group on a page, in line with the labels of its rows (the inset and the border). */
export const groupTitle = "mb-2 px-[17px] text-title font-semibold text-ink";

/** A group of rows under its title, with a `note` that explains it at its foot. */
export function SettingsSection({
  title,
  note,
  inDialog,
  onPage,
  children,
}: {
  title?: string;
  note?: ReactNode;
  /** In a dialog: 12px insets, 10px corners, the title at the dialog's own edge. The dialog spaces its groups. */
  inDialog?: boolean;
  /** On a page of the main window: the title is a section heading. */
  onPage?: boolean;
  children: ReactNode;
}) {
  const Title = inDialog ? "h3" : "h2";
  return (
    <section className={cn(!inDialog && "first:mt-0", !inDialog && (onPage ? "mt-8" : "mt-6"))}>
      {title && <Title className={cn(groupTitle, !onPage && "text-control", inDialog && "px-0")}>{title}</Title>}
      <div className={cn(groupBox, "divide-y divide-line", inDialog && "rounded-[10px] [--row-corner:9px] [--row-inset:12px]")}>{children}</div>
      {note && <div className={cn("mt-2 max-w-[560px] text-pretty text-caption text-ink-2", inDialog ? "mx-0" : "mx-[17px]")}>{note}</div>}
    </section>
  );
}

/** A second line of text has 8px to the lines above and below it. */
const row = (hint: ReactNode) => cn("flex min-h-[44px] items-center gap-4 px-(--row-inset)", hint ? "py-2" : "py-1.5");

/** One setting: a label, an optional hint under it, and its control at the end. 44px at least. */
export function SettingsRow({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  children?: ReactNode;
}) {
  return (
    <div className={row(hint)}>
      <div className="min-w-0 flex-1">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="text-control text-ink">
            {label}
          </label>
        ) : (
          <div className="text-control text-ink">{label}</div>
        )}
        {hint && <div className="mt-0.5 text-pretty text-caption text-ink-2">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

/** A row that opens something. The whole row is the button. */
export function SettingsOpenRow({ label, hint, keys, onClick }: { label: string; hint?: string; keys?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        row(hint),
        "w-full text-start outline-none transition-colors duration-[var(--dur-fast)] hover:bg-hover active:bg-press active:duration-0 focus-visible:shadow-ring-inset",
        // The ring follows the corners of the group instead of ending at them.
        "first:rounded-t-(--row-corner) last:rounded-b-(--row-corner)",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-control text-ink">{label}</span>
        {hint && <span className="mt-0.5 block text-pretty text-caption text-ink-2">{hint}</span>}
      </span>
      {keys && <Keys keys={keys} form="text" />}
      <ChevronRight aria-hidden className="size-3.5 shrink-0 text-ink-3 rtl:-scale-x-100" />
    </button>
  );
}

/** A section whose settings could not be read. */
export function SettingsLoadError({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <SettingsRow label={label}>
      <Button size="sm" onClick={onRetry}>
        {t("common.retry")}
      </Button>
    </SettingsRow>
  );
}

/** Running text among the rows of a section, such as what stands in place of an empty list. */
export function SettingsNote({ children }: { children: ReactNode }) {
  return <div className="px-(--row-inset) py-2.5 text-pretty text-caption leading-relaxed text-ink-2">{children}</div>;
}
