// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Anki's Tools: Check Database, Check Media, Empty Cards and backups. */
import { invoke } from "@tauri-apps/api/core";
import { ChevronRight, CircleAlert, CircleCheck, CircleX } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { toast } from "sonner";

import { confirm } from "@/components/confirm";
import { SettingsRow, SettingsSection } from "@/components/settings";
import { Button, cn, Dialog, LateSpinner, Spinner, Switch } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { EmptyCardsReport, EmptyCardsReport_NoteWithEmptyCards } from "@/lib/anki/proto/anki/card_rendering_pb";
import type { CheckMediaResponse } from "@/lib/anki/proto/anki/media_pb";
import { errorMessage } from "@/lib/dom";
import { t, tr } from "@/lib/i18n";
import { onQueriesReset } from "@/lib/queries";
import { countSharedGuids, giveOwnGuids } from "@/lib/shared-guids";
import { tsg } from "@/lib/strings/shared-guids";
import { tt } from "@/lib/strings/tools";
import { InlineError } from "@/screens/filtered/FilteredDeckDialog";
import { num } from "@/screens/stats/format";

interface DatabaseReport {
  kind: "database";
  busy: boolean;
  error: string | null;
  problems: string[] | null;
  /** How many Notes share a GUID; 0 when none does, which the dialog then does not mention. */
  shared: number;
  repair: { state: "offered" | "running" } | { state: "failed"; message: string } | { state: "done"; count: number };
}

type Report =
  | DatabaseReport
  | { kind: "media"; busy: boolean; error: string | null; result: CheckMediaResponse | null }
  | { kind: "empty"; busy: boolean; error: string | null; result: EmptyCardsReport | null };

const useTools = create<{ report: Report | null }>(() => ({ report: null }));

// A report belongs to the collection it was made from. Over another one its buttons would work on that.
onQueriesReset(() => useTools.setState({ report: null }));

/**
 * Opens a tool's dialog, except while a repair runs: the Mac's menu bar works
 * beside a dialog, and what comes of the repair must still be told.
 */
function start(report: Report): boolean {
  const { report: shown } = useTools.getState();
  if (shown?.kind === "database" && shown.repair.state === "running") return false;
  useTools.setState({ report });
  return true;
}

export async function checkDatabase(): Promise<void> {
  const report: DatabaseReport = { kind: "database", busy: true, error: null, problems: null, shared: 0, repair: { state: "offered" } };
  const fail = (error: unknown) => toast.error(tr("database-check-title"), { description: errorMessage(error) });
  if (!start(report)) return;
  try {
    const { problems } = await core.checkDatabase();
    // What the core found and fixed is told even when this cannot be.
    const shared = await countSharedGuids().catch((error: unknown) => {
      fail(error);
      return 0;
    });
    useTools.setState({ report: { ...report, busy: false, problems, shared } });
  } catch (error) {
    useTools.setState({ report: { ...report, busy: false, error: errorMessage(error) } });
  }
}

/** Gives the Notes that share a GUID their own. The dialog stays open until it can say what came of it. */
async function repairSharedGuids(report: DatabaseReport): Promise<void> {
  if (report.repair.state === "running") return;
  const show = (repair: DatabaseReport["repair"]) => useTools.setState({ report: { ...report, repair } });
  show({ state: "running" });
  try {
    show({ state: "done", count: await giveOwnGuids() });
  } catch (error) {
    show({ state: "failed", message: errorMessage(error) });
  }
}

export async function checkMedia(): Promise<void> {
  if (!start({ kind: "media", busy: true, error: null, result: null })) return;
  try {
    const result = await core.checkMedia();
    useTools.setState({ report: { kind: "media", busy: false, error: null, result } });
  } catch (error) {
    useTools.setState({ report: { kind: "media", busy: false, error: errorMessage(error), result: null } });
  }
}

export async function emptyCards(): Promise<void> {
  if (!start({ kind: "empty", busy: true, error: null, result: null })) return;
  try {
    const result = await core.getEmptyCards();
    useTools.setState({ report: { kind: "empty", busy: false, error: null, result } });
  } catch (error) {
    useTools.setState({ report: { kind: "empty", busy: false, error: errorMessage(error), result: null } });
  }
}

export async function createBackup(): Promise<void> {
  const id = toast.loading(t("tools.backingUp"));
  try {
    await invoke<boolean>("collection_backup");
    toast.success(t("tools.backupCreated"), { id });
  } catch (error) {
    toast.error(t("tools.backupFailed"), { id, description: errorMessage(error) });
  }
}

/* ------------------------------ Shared ReportDialog pieces ------------------------------ */

function ReportDialog({
  title,
  busy,
  busyText,
  onClose,
  footer,
  children,
}: {
  title: string;
  busy: boolean;
  busyText: string;
  onClose: () => void;
  footer: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={title} width={520} footer={footer}>
      <div className="flex min-h-[132px] flex-col gap-4 pb-1">
        {busy ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 py-6 text-center text-control text-ink-2">
            <Spinner className="size-5" />
            <span>{busyText}</span>
          </div>
        ) : (
          children
        )}
      </div>
    </Dialog>
  );
}

function StatusLine({ tone, title, detail }: { tone: "clean" | "alert" | "failed"; title: string; detail?: string }) {
  const Icon = tone === "failed" ? CircleX : tone === "alert" ? CircleAlert : CircleCheck;
  const color = tone === "failed" ? "text-danger" : tone === "alert" ? "text-ink" : "text-ink-2";
  return (
    <div className="flex items-start gap-2.5">
      <Icon aria-hidden className={cn("mt-px size-5 shrink-0", color)} />
      <div className="min-w-0 flex-1">
        <p className="selectable text-body font-semibold text-ink">{title}</p>
        {detail && <p className="selectable mt-0.5 text-caption text-ink-2">{detail}</p>}
      </div>
    </div>
  );
}

function ReportDetails({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  if (!text.trim()) return null;
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      toast.success(tt("copied"));
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-[6px] py-1 text-caption font-medium text-ink-2 transition-colors duration-[var(--dur-fast)] hover:text-ink"
      >
        <ChevronRight aria-hidden className={cn("size-3.5 text-ink-3 transition-transform duration-[var(--dur-fast)]", open && "rotate-90")} />
        {tt("details")}
      </button>
      {open && (
        <div className="mt-1.5 overflow-hidden rounded-[10px] border border-line bg-group">
          <div className="flex items-center justify-end border-b border-line px-2 py-1">
            <Button size="sm" variant="ghost" onClick={copy}>
              {copied ? tt("copied") : tt("copy")}
            </Button>
          </div>
          <pre className="selectable max-h-[200px] overflow-auto whitespace-pre-wrap p-3 font-mono text-caption leading-relaxed text-ink-2">
            {text}
          </pre>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ Empty Cards report parser ------------------------------ */

function decodeEntities(text: string): string {
  return text
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#x27;", "'");
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, "")).trim();
}

function extractNotetypeName(heading: string): string {
  const pattern = tr("empty-cards-for-note-type", { notetype: "\0" });
  const nul = pattern.indexOf("\0");
  if (nul >= 0) {
    const prefix = pattern.slice(0, nul);
    const suffix = pattern.slice(nul + 1);
    if (heading.startsWith(prefix) && heading.endsWith(suffix)) {
      const inner = heading.slice(prefix.length, heading.length - suffix.length).trim();
      if (inner) return inner;
    }
  }
  const enMatch = heading.match(/^Empty cards for\s+(.+?)[:：]\s*$/i);
  if (enMatch) return enMatch[1].trim();
  return heading.replace(/[:：]\s*$/, "").trim();
}

/** Parses Anki's HTML empty-cards report into per-Note-Type counts and clean plain text for Details. */
export function parseEmptyCardsReport(
  html: string,
  notes: Pick<EmptyCardsReport_NoteWithEmptyCards, "noteId" | "cardIds">[],
): { groups: { notetype: string; cards: number }[]; plain: string } {
  const byNote = new Map(notes.map((n) => [String(n.noteId), n.cardIds.length]));
  const groups: { notetype: string; cards: number }[] = [];
  const lines: string[] = [];

  const sectionRe = /<div><b>([\s\S]*?)<\/b><\/div>\s*<ol>([\s\S]*?)<\/ol>/gi;
  for (const [, rawHead, rawList] of html.matchAll(sectionRe)) {
    const heading = stripTags(rawHead);
    const notetype = extractNotetypeName(heading);
    lines.push(heading);
    let cards = 0;
    for (const [, rawItem] of rawList.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const text = stripTags(rawItem);
      lines.push(`  ${text}`);
      const nid = text.match(/\[anki:nid:(\d+)\]/)?.[1];
      cards += nid && byNote.has(nid) ? byNote.get(nid)! : 1;
    }
    if (cards > 0) groups.push({ notetype, cards });
  }

  if (groups.length === 0 && notes.length > 0) {
    const total = notes.reduce((s, n) => s + n.cardIds.length, 0);
    groups.push({ notetype: tt("emptyNoteTypeFallback"), cards: total });
  }
  const plain = lines.length > 0 ? lines.join("\n") : stripTags(html);
  return { groups, plain };
}

/* ------------------------------ Check Database ------------------------------ */

/** What Check Database found, with the offer to repair Notes that share a GUID. Nothing changes without the click. */
function DatabaseDialog({ report, onClose }: { report: DatabaseReport; onClose: () => void }) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const { problems, shared, repair, error } = report;
  const running = repair.state === "running";
  const done = repair.state === "done";
  // The button that was pressed is gone then, and the focus with it.
  useLayoutEffect(() => {
    if (done) closeButton.current?.focus();
  }, [done]);
  const close = () => !running && onClose();

  const messages = problems ?? [];
  const hasMultiple = messages.length > 1;
  const tone = error ? "failed" : shared > 0 && !done ? "alert" : "clean";
  const statusTitle = error
    ? tt("dbFailed")
    : messages.length === 0
      ? tr("database-check-rebuilt")
      : messages.length === 1
        ? messages[0]
        : tt("dbFixed", { count: num(messages.length) });

  return (
    <ReportDialog
      title={tr("database-check-title")}
      busy={report.busy}
      busyText={tr("database-check-checking-integrity")}
      onClose={close}
      footer={
        <>
          <LateSpinner active={running} className="me-auto self-center" />
          {error && (
            <Button onClick={() => void checkDatabase()}>
              {t("common.retry")}
            </Button>
          )}
          {!error && shared > 0 && !done && (
            // Busy rather than disabled: a disabled button would drop the focus.
            <Button variant="primary" aria-busy={running} className="order-2" onClick={() => void repairSharedGuids(report)}>
              {tsg("give")}
            </Button>
          )}
          {/* Dims with the spinner: most repairs are over before. Close is always secondary. */}
          <Button
            ref={closeButton}
            aria-disabled={running}
            className={cn(shared > 0 && !done && "order-1", "aria-disabled:opacity-45 aria-disabled:delay-500")}
            onClick={close}
          >
            {t("common.close")}
          </Button>
        </>
      }
    >
      <StatusLine tone={tone} title={statusTitle} detail={error ?? undefined} />
      {!error && hasMultiple && (
        <>
          <SettingsSection inDialog>
            {messages.map((message, i) => (
              <SettingsRow key={i} label={message} />
            ))}
          </SettingsSection>
          <ReportDetails key={messages.join("\n")} text={messages.join("\n")} />
        </>
      )}
      {/* Always there, so a screen reader says what appears in it. */}
      <div role="status">
        {!error && shared > 0 && (
          <SettingsSection inDialog>
            <div className="flex flex-col gap-1.5 px-(--row-inset) py-3 text-control text-ink-2 text-pretty">
              {done ? (
                <p className="text-ink">{tsg("given", { count: repair.count })}</p>
              ) : (
                <>
                  <p className="font-medium text-ink">{tsg("shared", { count: shared })}</p>
                  <p className="text-caption text-ink-2">{tsg("why")}</p>
                  <p className="text-caption text-ink-2">{tsg("cost")}</p>
                </>
              )}
            </div>
          </SettingsSection>
        )}
      </div>
      {repair.state === "failed" && <InlineError text={`${tsg("failed")} ${repair.message}`} />}
    </ReportDialog>
  );
}

/* ------------------------------ Check Media & Empty Cards ------------------------------ */

export function ToolsHost() {
  const report = useTools((s) => s.report);
  const [keepNotes, setKeepNotes] = useState(true);
  const [working, setWorking] = useState(false);
  const keepNotesId = useId();
  const close = () => useTools.setState({ report: null });
  /** Runs one of the Check Media actions; the dialog closes after it unless it keeps the report. */
  const run = async (action: () => Promise<void>, closeAfter = true) => {
    setWorking(true);
    try {
      await action();
      if (closeAfter) close();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setWorking(false);
    }
  };

  if (!report) return null;

  if (report.kind === "database") return <DatabaseDialog report={report} onClose={close} />;

  if (report.kind === "media") {
    const { result, error } = report;
    const deleteUnused = async () => {
      if (!result) return;
      const ok = await confirm({
        title: tr("media-check-delete-unused"),
        message: tr("media-check-delete-unused-confirm"),
        confirm: tr("media-check-delete-unused"),
        danger: true,
      });
      if (!ok) return;
      await run(async () => {
        await core.trashMediaFiles({ fnames: result.unused });
        toast.success(tr("media-check-delete-unused-complete", { count: result.unused.length }));
      });
    };
    // Notes that reference a file the media folder lacks get the `missing-media` tag, as upstream.
    const tagMissing = () =>
      run(async () => {
        await core.addNoteTags({ noteIds: result?.missingMediaNotes ?? [], tags: tr("media-check-missing-media-tag") });
        toast.success(tr("media-check-add-tag"));
      }, false);
    const hasFindings = !!result && (result.unused.length > 0 || result.missing.length > 0 || result.haveTrash);

    return (
      <ReportDialog
        key={report.kind}
        title={tr("media-check-window-title")}
        busy={report.busy}
        busyText={tt("checkingMedia")}
        onClose={close}
        footer={
          <>
            {error && <Button onClick={() => void checkMedia()}>{t("common.retry")}</Button>}
            <Button onClick={close}>{t("common.close")}</Button>
          </>
        }
      >
        {error ? (
          <StatusLine tone="failed" title={tt("mediaFailed")} detail={error} />
        ) : (
          result && (
            <>
              <StatusLine
                tone={hasFindings ? "alert" : "clean"}
                title={hasFindings ? tt("mediaFindings") : tt("mediaClean")}
                detail={hasFindings ? tt("mediaFindingsHint") : tt("mediaCleanHint")}
              />
              <SettingsSection inDialog>
                <SettingsRow label={tt("mediaUnused")}>
                  <div className="flex items-center gap-3">
                    <span className={cn("tabular text-control", result.unused.length > 0 ? "font-medium text-ink" : "text-ink-3")}>
                      {num(result.unused.length)}
                    </span>
                    {result.unused.length > 0 && (
                      <Button size="sm" disabled={working} onClick={() => void deleteUnused()}>
                        {`${tr("media-check-delete-unused")}…`}
                      </Button>
                    )}
                  </div>
                </SettingsRow>
                <SettingsRow label={tt("mediaMissing")}>
                  <div className="flex items-center gap-3">
                    <span className={cn("tabular text-control", result.missing.length > 0 ? "font-medium text-ink" : "text-ink-3")}>
                      {num(result.missing.length)}
                    </span>
                    {result.missing.length > 0 && (
                      <Button size="sm" disabled={working} onClick={() => void tagMissing()}>
                        {tt("mediaTagNotes")}
                      </Button>
                    )}
                  </div>
                </SettingsRow>
                {result.haveTrash && (
                  <SettingsRow label={tt("mediaTrash")}>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        disabled={working}
                        onClick={() =>
                          void run(async () => {
                            await core.emptyTrash();
                            toast.success(tr("media-check-trash-emptied"));
                          })
                        }
                      >
                        {tt("mediaEmpty")}
                      </Button>
                      <Button
                        size="sm"
                        disabled={working}
                        onClick={() =>
                          void run(async () => {
                            await core.restoreTrash();
                            toast.success(tr("media-check-trash-restored"));
                          })
                        }
                      >
                        {tt("mediaRestore")}
                      </Button>
                    </div>
                  </SettingsRow>
                )}
              </SettingsSection>
              <ReportDetails key={result.report} text={result.report} />
            </>
          )
        )}
      </ReportDialog>
    );
  }

  const { result, error } = report;
  const parsed = result ? parseEmptyCardsReport(result.report, result.notes) : null;
  const totalCards = result ? result.notes.reduce((sum, note) => sum + note.cardIds.length, 0) : 0;
  const toDelete = result
    ? result.notes.reduce((sum, note) => sum + (keepNotes && note.willDeleteNote ? Math.max(0, note.cardIds.length - 1) : note.cardIds.length), 0)
    : 0;

  const deleteEmpty = async () => {
    if (!result) return;
    setWorking(true);
    try {
      const cardIds: bigint[] = [];
      for (const note of result.notes) {
        // Keeping a note means leaving its first card when every card is empty.
        cardIds.push(...(keepNotes && note.willDeleteNote ? note.cardIds.slice(1) : note.cardIds));
      }
      const out = await core.removeCards({ cardIds });
      toast.success(tr("empty-cards-deleted-count", { count: out.count }));
      close();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setWorking(false);
    }
  };

  return (
    <ReportDialog
      key={report.kind}
      title={tr("empty-cards-window-title")}
      busy={report.busy}
      busyText={tt("checkingEmpty")}
      onClose={close}
      footer={
        <>
          {error && <Button onClick={() => void emptyCards()}>{t("common.retry")}</Button>}
          <Button onClick={close}>{t("common.close")}</Button>
          {!error && result && result.notes.length > 0 && (
            <Button variant="danger" disabled={working} onClick={() => void deleteEmpty()}>
              {tr("empty-cards-delete-button")}
            </Button>
          )}
        </>
      }
    >
      {error ? (
        <StatusLine tone="failed" title={tt("emptyFailed")} detail={error} />
      ) : (
        result &&
        (result.notes.length === 0 ? (
          <StatusLine tone="clean" title={tr("empty-cards-not-found")} detail={tt("emptyCleanHint")} />
        ) : (
          <>
            <StatusLine
              tone="alert"
              title={tt("emptyFindings", { cards: num(totalCards), notes: num(result.notes.length) })}
              detail={tt("emptyDeleteHint", { count: num(toDelete) })}
            />
            <SettingsSection inDialog>
              {parsed?.groups.map((group) => (
                <SettingsRow key={group.notetype} label={group.notetype}>
                  <span className="tabular text-control font-medium text-ink">{num(group.cards)}</span>
                </SettingsRow>
              ))}
              <SettingsRow label={tr("empty-cards-preserve-notes-checkbox")} htmlFor={keepNotesId}>
                <Switch
                  id={keepNotesId}
                  label={tr("empty-cards-preserve-notes-checkbox")}
                  checked={keepNotes}
                  onChange={setKeepNotes}
                />
              </SettingsRow>
            </SettingsSection>
            {parsed && <ReportDetails key={parsed.plain} text={parsed.plain} />}
          </>
        ))
      )}
    </ReportDialog>
  );
}
