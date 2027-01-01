// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { ScrollText } from "lucide-react";
import { Popover } from "radix-ui";
import { useRef, useState } from "react";

import { Button, cn, PopoverContent, Spinner, Tooltip } from "@/components/ui";
import { tr } from "@/lib/i18n";
import { useSync } from "@/lib/sync";

import { syncPill, syncRows, type SyncPill } from "./sync-pill";

/** Popover content shared by the toolbar's Sync button and Study's sync pill. */
export function SyncPopoverContent({ pill }: { pill: SyncPill }) {
  const rows = syncRows(pill.parts);
  return (
    <PopoverContent align="end" sideOffset={8} className="w-[300px] p-3 text-control">
      <div className="text-control font-semibold text-ink">{pill.title}</div>
      {rows.length > 0 && (
        <dl className="mt-2 flex flex-col" aria-live="polite">
          {rows.map((row, i) => (
            <div key={i} className="flex h-7 items-center justify-between gap-3">
              <dt className="min-w-0 truncate text-control font-normal text-ink">{row.label}</dt>
              {row.value && <dd className="tabular shrink-0 text-caption text-ink-2">{row.value}</dd>}
            </div>
          ))}
        </dl>
      )}
      {pill.abortable && (
        <div className="mt-3 flex items-center justify-between gap-2">
          <Button size="sm" variant="ghost" onClick={() => useSync.getState().showLog(true)}>
            <ScrollText />
            {tr("sync-media-log-button")}
          </Button>
          <Button size="sm" onClick={() => useSync.getState().abortMedia()}>
            {tr("sync-abort-button")}
          </Button>
        </div>
      )}
    </PopoverContent>
  );
}

/**
 * Sync progress for Study's top strip. It grows out of zero width, so nothing
 * beside it jumps. A click opens the full progress with Abort and the Media Log.
 * `closedClassName` lets a flex row cancel the gap that a collapsed pill leaves.
 */
export function SyncIndicator({ closedClassName }: { closedClassName?: string }) {
  const phase = useSync((s) => s.phase);
  const progress = useSync((s) => s.progress);
  const live = syncPill(phase, progress);
  const [open, setOpen] = useState(false);
  // The pill stays through its collapse instead of vanishing mid-motion.
  const last = useRef(live);
  if (live) last.current = live;
  const pill = live ?? last.current;
  if (!pill) return null;

  return (
    <div
      inert={!live}
      className={cn(
        "-m-[3px] grid min-w-0 transition-[grid-template-columns,opacity,margin] duration-[var(--dur)] ease-out",
        live ? "grid-cols-[1fr] opacity-100" : cn("grid-cols-[0fr] opacity-0", closedClassName),
      )}
    >
      <div className="overflow-hidden p-[3px]">
        <Popover.Root open={open && !!live} onOpenChange={setOpen}>
          <Tooltip content={pill.full}>
            <Popover.Trigger asChild>
              <button
                type="button"
                aria-label={pill.full}
                className="flex h-7 max-w-full items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2 text-caption tabular-nums text-ink-2 transition-colors duration-[var(--dur-fast)] hover:bg-hover active:bg-press active:duration-0 data-[state=open]:bg-hover"
              >
                <Spinner className="size-3.5 shrink-0" />
                <span className="min-w-0 max-w-40 truncate max-[999px]:hidden">{pill.short}</span>
              </button>
            </Popover.Trigger>
          </Tooltip>
          <SyncPopoverContent pill={pill} />
        </Popover.Root>
      </div>
    </div>
  );
}
