// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The result of an import: status line, overview group and every note's outcome (upstream ImportLogPage). */
import { useVirtualizer } from "@tanstack/react-virtual";
import { CheckCircle2, CircleAlert, CircleCheck, CirclePlus, RefreshCw, Search, XCircle } from "lucide-react";
import { useMemo, useRef } from "react";

import { SettingsSection } from "@/components/settings";
import { Button, cn, IconButton } from "@/components/ui";
import type { ImportResponse, ImportResponse_Note } from "@/lib/anki/proto/anki/import_export_pb";
import { tr } from "@/lib/i18n";
import { ti } from "@/lib/strings/import";

import { logRows, summaries, summaryCount, type SummaryKind } from "./log";

const ICONS: Record<SummaryKind, typeof CirclePlus> = {
  added: CirclePlus,
  skipped: CheckCircle2,
  updated: RefreshCw,
  failed: XCircle,
};

const ICON_TONE: Record<SummaryKind, string> = {
  added: "text-new",
  skipped: "text-ink-3",
  updated: "text-due",
  failed: "text-danger",
};

const ROW = 32;

function plain(fields: string[]): string {
  return fields.map((f) => f.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()).join(", ");
}

export function ImportLog({
  response,
  onBrowse,
  maxTableHeight = 420,
  inDialog = false,
}: {
  response: ImportResponse;
  onBrowse: (notes: ImportResponse_Note[]) => void;
  maxTableHeight?: number;
  inDialog?: boolean;
}) {
  const log = response.log;
  const list = useMemo(() => (log ? summaries(log) : []), [log]);
  const rows = useMemo(() => logRows(list), [list]);
  const scroller = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => ROW, overscan: 12 });

  if (!log) return null;

  const failedCount = summaryCount(list.find((s) => s.kind === "failed")!);
  const StatusIcon = failedCount > 0 ? CircleAlert : CircleCheck;
  const nonEmpty = list.filter((summary) => summaryCount(summary) > 0);

  return (
    <div className={cn("flex flex-col", inDialog ? "gap-4" : "gap-6")}>
      <div className="flex items-start gap-2.5" role="status">
        <StatusIcon aria-hidden className={cn("mt-0.5 size-5 shrink-0", failedCount > 0 ? "text-ink" : "text-ink-2")} />
        <div className="min-w-0">
          <p className="text-body font-semibold text-ink">{tr("importing-notes-found-in-file2", { notes: log.foundNotes })}</p>
          {nonEmpty.length > 0 && (
            <p className="tabular mt-0.5 text-caption text-ink-2">
              {nonEmpty.map((summary) => tr(summary.summary, { count: summaryCount(summary) })).join(" · ")}
            </p>
          )}
        </div>
      </div>

      {nonEmpty.length > 0 && (
        <SettingsSection onPage={!inDialog} inDialog={inDialog}>
          {nonEmpty.map((summary) => {
            const count = summaryCount(summary);
            const Icon = ICONS[summary.kind];
            return (
              <div key={summary.kind} className="flex min-h-[44px] items-center gap-3 px-(--row-inset) py-1.5 text-control text-ink">
                <Icon className={cn("size-4 shrink-0", ICON_TONE[summary.kind])} aria-hidden="true" />
                <span className="tabular min-w-0 flex-1">{tr(summary.summary, { count })}</span>
                {summary.canBrowse && (
                  <Button size="sm" onClick={() => onBrowse(summary.queues.flatMap((q) => q.notes))}>
                    {ti("showInBrowse")}
                  </Button>
                )}
              </div>
            );
          })}
        </SettingsSection>
      )}

      {rows.length > 0 && (
        <SettingsSection onPage={!inDialog} inDialog={inDialog} title={tr("importing-details")}>
          <div role="row" className="grid h-7 grid-cols-[56px_120px_1fr_44px] items-center bg-surface-2 px-2 text-micro font-semibold text-ink-3">
            <span role="columnheader" className="px-2 text-end">
              #
            </span>
            <span role="columnheader" className="px-2">
              {tr("importing-status")}
            </span>
            <span role="columnheader" className="px-2">
              {tr("editing-fields")}
            </span>
            <span />
          </div>
          <div ref={scroller} role="table" aria-label={tr("importing-details")} className="overflow-y-auto bg-surface" style={{ maxHeight: maxTableHeight }}>
            <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualizer.getVirtualItems().map((item) => {
                const row = rows[item.index];
                const text = plain(row.note.fields);
                return (
                  <div
                    key={item.key}
                    role="row"
                    className="absolute inset-x-0 grid grid-cols-[56px_120px_1fr_44px] items-center border-b border-line-soft px-2 text-control last:border-b-0"
                    style={{ top: item.start, height: ROW }}
                  >
                    <span role="cell" className="tabular px-2 text-end text-ink-3">
                      {item.index + 1}
                    </span>
                    <span role="cell" title={tr(row.queue.reason)} className={cn("truncate px-2", row.summary.kind === "failed" ? "text-danger" : "text-ink-2")}>
                      {tr(row.summary.action)}
                    </span>
                    <span role="cell" title={text} className="selectable truncate px-2 text-ink">
                      {text}
                    </span>
                    <span role="cell" className="grid place-items-center">
                      {row.summary.canBrowse && (
                        <IconButton size="sm" label={ti("showInBrowse")} onClick={() => onBrowse([row.note])}>
                          <Search />
                        </IconButton>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </SettingsSection>
      )}
    </div>
  );
}
