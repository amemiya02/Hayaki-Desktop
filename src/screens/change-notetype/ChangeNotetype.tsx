// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Change Note Type, rebuilt natively from Anki's Svelte page
 * (ts/routes/change-notetype): pick the new Note Type, then say where each
 * of its fields and Card Templates comes from.
 */
import { AlertTriangle, ArrowRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { confirm } from "@/components/confirm";
import { SettingsNote, SettingsSection } from "@/components/settings";
import { ToolbarButton } from "@/components/toolbar";
import { ChoiceField, LateSpinner, LoadError } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { NotetypeNameId } from "@/lib/anki/proto/anki/notetypes_pb";
import { errorMessage } from "@/lib/dom";
import { t, tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { tcn } from "@/lib/strings/change-notetype";
import { schemaModified } from "@/screens/notetypes/schema";
import { ToolbarItems, usePageTitle } from "@/shell/toolbar-slot";

import { fromInfo, mapFor, MapContext, newNames, oldNames, setOld, toRequest, unchanged, unusedItems, type MappingState } from "./model";

/** Old on the left, new on the right, and an arrow between them: every row of the page has the same three columns. */
const COLS = "grid grid-cols-[minmax(0,1fr)_16px_minmax(0,1fr)] items-center gap-3 px-(--row-inset)";
const ROW = `${COLS} min-h-[44px] py-1.5`;

/** Anki breaks the lines of its warnings by hand. Here each paragraph runs on, with no space after a full-width stop. */
const runOn = (text: string) => text.trim().replace(/([^\n])\n(?!\n)/g, "$1 ").replace(/([。！？]) +/g, "$1");

const Arrow = () => <ArrowRight aria-hidden className="size-4 text-ink-3 rtl:rotate-180" />;

export function ChangeNotetype({ noteIds }: { noteIds: bigint[] }) {
  const back = useNav((s) => s.back);
  const [notetypes, setNotetypes] = useState<NotetypeNameId[] | null>(null);
  const [state, setState] = useState<MappingState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [needsFullSync, setNeedsFullSync] = useState(true);
  const request = useRef(0);
  const shown = useRef(false);

  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setError(null);
    if (noteIds.length === 0) {
      setError(tcn("noNotes"));
      return;
    }
    try {
      const [{ ntid }, names, modified] = await Promise.all([
        core.getSingleNotetypeOfNotes({ noteIds }),
        core.getNotetypeNames(),
        schemaModified().catch(() => false),
      ]);
      const info = await core.getChangeNotetypeInfo({ oldNotetypeId: ntid, newNotetypeId: ntid });
      setNotetypes(names.entries);
      setState(fromInfo(info));
      setNeedsFullSync(!modified);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [noteIds]);

  useEffect(() => {
    void load();
  }, [load]);

  const pick = async (index: number) => {
    if (!state || !notetypes) return;
    const target = notetypes[index];
    const oldId = state.info.input?.oldNotetypeId ?? 0n;
    const id = ++request.current;
    setSwitching(true);
    try {
      const info = await core.getChangeNotetypeInfo({ oldNotetypeId: oldId, newNotetypeId: target.id });
      if (id === request.current) setState(fromInfo(info));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      if (id === request.current) setSwitching(false);
    }
  };

  const save = async () => {
    if (!state || saving || switching) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (unchanged(state)) {
      toast(tcn("noChanges"));
      return;
    }
    const newName = notetypes?.find((n) => n.id === state.info.input?.newNotetypeId)?.name ?? "";
    const lead = tcn(noteIds.length === 1 ? "confirmLeadOne" : "confirmLead", { count: noteIds.length, old: state.info.oldNotetypeName, new: newName });
    const ok = await confirm({
      title: tr("browsing-change-notetype"),
      message: needsFullSync ? runOn(`${lead} ${tr("qt-misc-the-requested-change-will-require-a")}`) : lead,
      confirm: tr("actions-save"),
    });
    if (!ok) return;
    setSaving(true);
    try {
      await core.changeNotetype(toRequest(state, noteIds));
      toast.success(tr("browsing-notes-updated", { count: noteIds.length }));
      // Back may have been pressed while it was saved.
      if (shown.current) back();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !document.querySelector("[role=dialog]")) {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  usePageTitle({ subtitle: saving ? tcn("applying") : tr("browsing-note-count", { count: noteIds.length }) });

  const ready = state !== null && notetypes !== null && !error;
  return (
    <>
      <ToolbarItems>
        <ToolbarButton prominent label={tr("actions-save")} keys="Ctrl+Enter" busy={saving} disabled={!ready || saving || switching} onClick={() => void save()}>
          {tr("actions-save")}
        </ToolbarButton>
      </ToolbarItems>
      {/* The toolbar's subtitle is no live region. */}
      <span role="status" className="sr-only">
        {saving && tcn("applying")}
      </span>
      {error ? (
        <LoadError title={tcn("loadFailed")} error={error} onRetry={noteIds.length > 0 ? () => void load() : undefined} onClose={back} />
      ) : !ready ? (
        <div role="status" aria-label={t("common.loading")} className="grid h-full place-items-center">
          <LateSpinner className="size-5" />
        </div>
      ) : (
        <div className="h-full overflow-y-auto">
          <div className="max-w-[768px] px-6 pb-16 pt-6" aria-busy={switching}>
            <SettingsSection onPage note={needsFullSync && runOn(tr("deck-config-will-require-full-sync"))}>
              <div className={ROW}>
                <span className="truncate text-control text-ink-2" title={state.info.oldNotetypeName}>
                  {state.info.oldNotetypeName}
                </span>
                <Arrow />
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="min-w-0 max-w-[260px] flex-1 [&_button]:w-full">
                    <ChoiceField
                      label={tcn("target")}
                      value={Math.max(0, notetypes.findIndex((n) => n.id === state.info.input?.newNotetypeId))}
                      choices={notetypes.map((n, i) => ({ value: i, label: n.name }))}
                      onChange={(i) => void pick(i)}
                    />
                  </div>
                  <LateSpinner active={switching} />
                </div>
              </div>
            </SettingsSection>
            <Mapper state={state} ctx={MapContext.Field} onChange={setState} />
            <Mapper state={state} ctx={MapContext.Template} onChange={setState} />
          </div>
        </div>
      )}
    </>
  );
}

function Mapper({ state, ctx, onChange }: { state: MappingState; ctx: MapContext; onChange: (state: MappingState) => void }) {
  const title = ctx === MapContext.Field ? tr("change-notetype-fields") : tr("change-notetype-templates");
  const unused = unusedItems(state, ctx);
  const olds = oldNames(state, ctx);
  const news = newNames(state, ctx);
  const nothing = olds.length;
  const choices = [...olds.map((name, i) => ({ value: i, label: name })), { value: nothing, label: tr("change-notetype-nothing") }];

  if (ctx === MapContext.Template && !state.templates) {
    return (
      <SettingsSection onPage title={title}>
        <SettingsNote>
          <span className="whitespace-pre-line">{runOn(tr("change-notetype-to-from-cloze"))}</span>
        </SettingsNote>
      </SettingsSection>
    );
  }
  return (
    <SettingsSection onPage title={title} note={unused.length > 0 && <Unused names={unused} ctx={ctx} />}>
      <div className={`${COLS} h-7 text-micro font-semibold text-ink-3`}>
        <span>{tr("change-notetype-current")}</span>
        <span />
        <span>{tr("change-notetype-new")}</span>
      </div>
      <ul className="divide-y divide-line">
        {mapFor(state, ctx).map((old, newIndex) => (
          <li key={`${newIndex}-${news[newIndex]}`} className={ROW}>
            <div className="min-w-0 [&_button]:w-full">
              <ChoiceField
                label={tcn("mapTo", { new: news[newIndex] })}
                value={old ?? nothing}
                choices={choices}
                onChange={(v) => onChange(setOld(state, ctx, newIndex, v === nothing ? null : v))}
              />
            </div>
            <Arrow />
            <span className={`truncate text-control ${old === null ? "text-ink-3" : "text-ink"}`} title={news[newIndex]}>
              {news[newIndex]}
            </span>
          </li>
        ))}
      </ul>
    </SettingsSection>
  );
}

/** What nothing takes up any more, and is lost. */
function Unused({ names, ctx }: { names: string[]; ctx: MapContext }) {
  const [expanded, setExpanded] = useState(false);
  const max = 3;
  const lead = ctx === MapContext.Field ? tr("change-notetype-will-discard-content") : tr("change-notetype-will-discard-cards");
  return (
    <div role="status" className="flex items-start gap-2 text-danger">
      <span className="flex h-[1lh] shrink-0 items-center">
        <AlertTriangle aria-hidden className="size-3.5" />
      </span>
      <div className="min-w-0">
        <p>{lead}</p>
        <p className="break-words text-ink">
          {expanded || names.length <= max ? names.join(", ") : `${names.slice(0, max).join(", ")} … (+${names.length - max})`}
        </p>
        {names.length > max && (
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="mt-1 rounded-[6px] font-medium text-accent-ink hover:underline">
            {expanded ? tr("change-notetype-collapse") : tr("change-notetype-expand")}
          </button>
        )}
      </div>
    </div>
  );
}
