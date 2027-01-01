// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Browse's inspector: the editor of the selected row's Note. While the next
 * Note loads the last one stays in view, locked, as its row is no longer the
 * one selected.
 */
import { Flag } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { NoteEditor } from "@/components/editor/NoteEditor";
import { Keys } from "@/components/keys";
import { cn, LateSpinner, Tooltip } from "@/components/ui";
import { ariaChord } from "@/lib/chord";
import { tr } from "@/lib/i18n";

import { NoteReader, type Shown } from "./inspector";
import type { ActionId } from "./keys";

interface Props {
  /** The one row selected, if there is just one. */
  row: bigint | null;
  /** Its Note: undefined until it is known, null when there is none to edit. */
  noteId: bigint | null | undefined;
  /** What to say when there is none. */
  empty: ReactNode;
}

interface Ready {
  /** Told whether the selected row's Note is in view, and false when the inspector closes. */
  onReady: (ready: boolean) => void;
}

export function NoteInspector({ onReady, ...props }: Props & Ready) {
  const { row, noteId } = props;
  const [shown, setShown] = useState<Shown | null>(null);
  const [reader] = useState(() => new NoteReader(setShown));
  useEffect(() => {
    reader.follow(row, noteId);
    return () => reader.stop();
  }, [reader, row, noteId]);

  const ready = isReady(shown, noteId);
  useEffect(() => {
    onReady(ready);
    return () => onReady(false);
  }, [ready, row]);

  return <InspectorView shown={shown} {...props} />;
}

/** Whether the Note in view is the selected row's, and so may be edited. */
function isReady(shown: Shown | null, noteId: Props["noteId"]): boolean {
  return shown !== null && shown.noteId === noteId;
}

export function InspectorView({ shown, row, noteId, empty }: Props & { shown: Shown | null }) {
  // The same element while the Note is, so passing over other rows does not render its fields again.
  const editor = useMemo(() => shown && <NoteEditor key={String(shown.noteId)} noteId={shown.noteId} opened={shown.opened} />, [shown]);
  if (noteId === null) return empty;
  const ready = isReady(shown, noteId);
  return (
    <div className="relative h-full">
      <div className="h-full" inert={!ready}>
        {editor}
      </div>
      <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center has-[svg]:bg-bg/75">
        <LateSpinner key={String(row)} active={!ready && row !== null} className="size-5" />
      </div>
    </div>
  );
}

export interface InspectorFlagItem {
  id: ActionId;
  n: number;
  label: string;
  shortcut?: string;
  checked: boolean;
}

export interface InspectorActionItem {
  id: ActionId;
  label: string;
  icon: ReactNode;
  shortcut?: string;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
}

/**
 * Inspector content when multiple rows are selected: the shared 32px header
 * strip ("4 Cards selected") and the row menu's actions as 32px rows in groups,
 * arranged in columns when the inspector sits under the table.
 */
export function MultiSelectionPanel({
  title,
  flags,
  groups,
  below,
  onAction,
}: {
  title: string;
  flags: InspectorFlagItem[];
  groups: InspectorActionItem[][];
  below: boolean;
  onAction: (id: ActionId) => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[var(--inspector-head-h,32px)] shrink-0 items-center border-b border-line bg-surface-2 px-5 text-caption font-medium text-ink">
        <span className="tabular truncate">{title}</span>
      </div>
      <div className="@container min-h-0 flex-1 overflow-auto p-5">
        <div className={cn(below ? "grid grid-cols-[repeat(auto-fit,minmax(176px,1fr))] gap-x-6 gap-y-3" : "flex flex-col gap-3")}>
          {groups.map((group, gi) => (
            <div
              key={gi}
              className={cn(
                "flex flex-col",
                gi > 0 && (below ? "@max-[415px]:border-t @max-[415px]:border-line @max-[415px]:pt-3" : "border-t border-line pt-3"),
              )}
            >
              {gi === 0 && (
                <div role="group" aria-label={tr("browsing-flag")} className="-ms-1.5 mb-1 flex h-8 items-center gap-0.5">
                  {flags.map((f) => (
                    <Tooltip key={f.id} content={f.label} keys={f.shortcut}>
                      <button
                        type="button"
                        data-action={f.id}
                        aria-label={f.label}
                        aria-keyshortcuts={ariaChord(f.shortcut)}
                        aria-pressed={f.checked}
                        onClick={() => onAction(f.id)}
                        className={cn(
                          "grid size-7 shrink-0 place-items-center rounded-[7px] transition-colors duration-[var(--dur-fast)] hover:bg-hover active:bg-press active:duration-0",
                          f.checked && "bg-selected",
                        )}
                      >
                        <Flag aria-hidden className="size-4" style={{ color: `var(--flag-${f.n})`, fill: `var(--flag-${f.n})` }} />
                      </button>
                    </Tooltip>
                  ))}
                </div>
              )}
              {group.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-action={item.id}
                  disabled={item.disabled}
                  aria-pressed={item.checked}
                  onClick={() => onAction(item.id)}
                  className={cn(
                    "-mx-2.5 flex h-8 w-[calc(100%+20px)] items-center gap-2 rounded-[8px] px-2.5 text-start text-control outline-none",
                    "transition-colors duration-[var(--dur-fast)] hover:bg-hover active:bg-press active:duration-0",
                    "focus-visible:shadow-ring-inset disabled:pointer-events-none disabled:opacity-45",
                    "[&_svg]:size-4 [&_svg]:shrink-0",
                    item.danger ? "text-danger [&_svg]:text-danger" : "text-ink [&_svg]:text-ink-2",
                  )}
                >
                  {item.icon}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.shortcut && <Keys keys={item.shortcut} form="text" className="shrink-0" />}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
