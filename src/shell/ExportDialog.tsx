// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { MessageInitShape } from "@bufbuild/protobuf";
import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { create } from "zustand";
import { toast } from "sonner";

import { PathText } from "@/components/path-text";
import { SettingsRow, SettingsSection } from "@/components/settings";
import { Button, ChoiceField, cn, Dialog, Menu, MenuCheckItem, MenuContent, MenuTrigger, Switch } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { ExportLimitSchema } from "@/lib/anki/proto/anki/import_export_pb";
import { errorMessage } from "@/lib/dom";
import { t, tr } from "@/lib/i18n";
import { refreshEverything } from "@/lib/queries";
import { tt } from "@/lib/strings/tools";

type Format = "apkg" | "colpkg" | "notes" | "cards";

const FORMATS: { format: Format; key: string; ext: string }[] = [
  { format: "apkg", key: "exporting-anki-deck-package", ext: "apkg" },
  { format: "colpkg", key: "exporting-anki-collection-package", ext: "colpkg" },
  { format: "notes", key: "exporting-notes-in-plain-text", ext: "txt" },
  { format: "cards", key: "exporting-cards-in-plain-text", ext: "txt" },
];

/** What to export: a Deck (or everything), or the notes selected in Browse. */
export type ExportTarget = bigint | null | { deckId?: bigint | null; noteIds?: bigint[] };

export const useExport = create<{
  open: boolean;
  deckId: bigint | null;
  noteIds: bigint[] | null;
  /** `show()`, `show(deckId)`, `show({ noteIds })` or `show(null, { noteIds })`. */
  show(target?: ExportTarget, options?: { noteIds?: bigint[] }): void;
  hide(): void;
}>((set) => ({
  open: false,
  deckId: null,
  noteIds: null,
  show: (target = null, options) => {
    const object = target !== null && typeof target === "object" ? target : null;
    const deckId = object ? (object.deckId ?? null) : (target as bigint | null);
    const noteIds = object?.noteIds ?? options?.noteIds ?? null;
    set({ open: true, deckId, noteIds: noteIds && noteIds.length ? noteIds : null });
  },
  hide: () => set({ open: false }),
}));

const exportLabel = () => tr("exporting-export").replace(/\.\.\.$|…$/, "");
const exportActionLabel = () => `${exportLabel()}…`;

/** Splits a trailing parenthetical note in an Anki option label into label + hint. */
function splitHint(text: string): { label: string; hint?: string } {
  const match = text.match(/^(.*?)\s*[（(]([^）)]+)[）)]$/);
  if (!match) return { label: text };
  return { label: match[1].trim(), hint: match[2].trim() };
}

function SwitchRow({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <SettingsRow label={label} hint={hint} htmlFor={id}>
      <Switch id={id} label={label} checked={checked} disabled={disabled} onChange={onChange} />
    </SettingsRow>
  );
}

/** Exports a Deck package (merges elsewhere), the whole collection (replaces elsewhere), or notes or Cards as plain text. */
export function ExportDialog({ initialFormat = "apkg" }: { initialFormat?: Format } = {}) {
  const { open, deckId, noteIds, hide } = useExport();
  const [format, setFormat] = useState<Format>(noteIds && initialFormat === "colpkg" ? "apkg" : initialFormat);
  const [deck, setDeck] = useState<string>(() => (noteIds ? "selected" : deckId !== null ? String(deckId) : "all"));
  const [scheduling, setScheduling] = useState(true);
  const [presets, setPresets] = useState(false);
  const [media, setMedia] = useState(true);
  const [legacy, setLegacy] = useState(false);
  const [html, setHtml] = useState(true);
  const [tags, setTags] = useState(true);
  const [withDeck, setWithDeck] = useState(false);
  const [withNotetype, setWithNotetype] = useState(false);
  const [guid, setGuid] = useState(false);
  const [busy, setBusy] = useState(false);
  const formatId = useId();
  const deckIdAttr = useId();
  const { data: names } = useQuery({
    queryKey: ["deckNames"],
    queryFn: () => core.getDeckNames({ skipEmptyDefault: true, includeFiltered: false }),
    enabled: open,
  });

  // Each time the dialog opens it starts from the Deck or selection it was opened for.
  // The format is kept between openings, except that a selection cannot be a collection.
  useEffect(() => {
    if (!open) return;
    setDeck(noteIds ? "selected" : deckId !== null ? String(deckId) : "all");
    if (noteIds) setFormat((f) => (f === "colpkg" ? "apkg" : f));
  }, [open, deckId, noteIds]);

  const spec = FORMATS.find((f) => f.format === format) ?? FORMATS[0];
  const isCollection = format === "colpkg";
  const isText = format === "notes" || format === "cards";

  const limit = (): MessageInitShape<typeof ExportLimitSchema> => ({
    limit:
      deck === "selected" && noteIds
        ? { case: "noteIds", value: { noteIds } }
        : deck === "all"
          ? { case: "wholeCollection", value: {} }
          : { case: "deckId", value: BigInt(deck) },
  });

  const run = async () => {
    const deckName = deck === "selected" ? tr("exporting-selected-notes") : names?.entries.find((e) => String(e.id) === deck)?.name;
    const base = isCollection ? tr("exporting-collection") : (deckName ?? tr("exporting-all-decks")).replace(/[\\/:*?"<>|^]+/g, "-");
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "").replace(/(\d{8})(\d{4})/, "$1-$2");
    const path = await save({
      defaultPath: `${base} ${stamp}.${spec.ext}`,
      filters: [{ name: tr(spec.key), extensions: [spec.ext] }],
    });
    if (!path) return;
    setBusy(true);
    const id = toast.loading(tr("exporting-exporting-file"));
    try {
      if (isCollection) {
        await invoke("collection_export_colpkg", { outPath: path, includeMedia: media, legacy });
        // The core closed the collection to copy it; what was asked for meanwhile failed.
        refreshEverything(false);
        toast.success(tr("exporting-collection-exported"), { id, description: path });
      } else if (format === "notes") {
        const count = await core.exportNoteCsv({ outPath: path, withHtml: html, withTags: tags, withDeck, withNotetype, withGuid: guid, limit: limit() });
        toast.success(tr("exporting-note-exported", { count: count.val }), { id, description: path });
      } else if (format === "cards") {
        const count = await core.exportCardCsv({ outPath: path, withHtml: html, limit: limit() });
        toast.success(tr("exporting-card-exported", { count: count.val }), { id, description: path });
      } else {
        const count = await core.exportAnkiPackage({
          outPath: path,
          options: { withScheduling: scheduling, withDeckConfigs: scheduling && presets, withMedia: media, legacy },
          limit: limit(),
        });
        toast.success(tr("exporting-note-exported", { count: count.val }), { id, description: path });
      }
      hide();
    } catch (error) {
      toast.error(tr("exporting-couldnt-save-file", { val: "" }).replace(/[:：]\s*$/, ""), {
        id,
        description: errorMessage(error),
      });
    } finally {
      setBusy(false);
    }
  };

  const formats = noteIds ? FORMATS.filter((f) => f.format !== "colpkg") : FORMATS;
  const formatHint = format === "apkg" ? t("export.apkgMeans") : isCollection ? t("export.colpkgMeans") : undefined;
  const selectedDeckName = names?.entries.find((e) => String(e.id) === deck)?.name.replaceAll("\x1f", "::");
  const legacyText = splitHint(tr("exporting-support-older-anki-versions"));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && hide()}
      title={exportLabel()}
      width={500}
      footer={
        <>
          <Button onClick={hide}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={busy} onClick={() => void run()}>
            {exportActionLabel()}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5 pb-1">
        <SettingsSection inDialog title={tt("exportFile")}>
          <SettingsRow label={t("export.format")} hint={formatHint} htmlFor={formatId}>
            <ChoiceField<Format>
              id={formatId}
              label={t("export.format")}
              value={format}
              onChange={setFormat}
              choices={formats.map((f) => ({ value: f.format, label: `${tr(f.key)} (.${f.ext})` }))}
            />
          </SettingsRow>
          {!isCollection && (
            <SettingsRow label={tr("decks-deck")} htmlFor={deckIdAttr}>
              {noteIds ? (
                <button
                  id={deckIdAttr}
                  type="button"
                  disabled
                  className="inline-flex h-8 w-[260px] max-w-full shrink-0 items-center justify-between gap-2 rounded-[8px] border border-line bg-surface px-2.5 text-start text-control font-normal text-ink opacity-45"
                >
                  <span className="min-w-0 truncate">{tr("exporting-selected-notes")}</span>
                  <ChevronDown aria-hidden className="size-3.5 shrink-0 text-ink-3" />
                </button>
              ) : (
                <Menu>
                  <MenuTrigger asChild>
                    <button
                      id={deckIdAttr}
                      type="button"
                      aria-label={tr("decks-deck")}
                      className={cn(
                        "inline-flex h-8 w-[260px] max-w-full shrink-0 items-center justify-between gap-2 rounded-[8px] border border-line bg-surface px-2.5 text-start text-control font-normal text-ink outline-none",
                        "transition-[border-color,box-shadow] duration-[var(--dur-fast)] hover:border-line-strong",
                        "focus-visible:border-accent focus-visible:shadow-ring focus-visible:outline-none data-[state=open]:border-accent",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        {deck === "all" || !selectedDeckName ? (
                          <span className="block truncate">{tr("exporting-all-decks")}</span>
                        ) : (
                          <PathText name={selectedDeckName} />
                        )}
                      </span>
                      <ChevronDown aria-hidden className="size-3.5 shrink-0 text-ink-3" />
                    </button>
                  </MenuTrigger>
                  <MenuContent align="end" sideOffset={4} className="w-[260px] max-w-[340px]">
                    <MenuCheckItem choice checked={deck === "all"} onSelect={() => setDeck("all")}>
                      {tr("exporting-all-decks")}
                    </MenuCheckItem>
                    {names?.entries.map((entry) => {
                      const clean = entry.name.replaceAll("\x1f", "::");
                      return (
                        <MenuCheckItem key={String(entry.id)} choice checked={deck === String(entry.id)} onSelect={() => setDeck(String(entry.id))}>
                          <PathText name={clean} />
                        </MenuCheckItem>
                      );
                    })}
                  </MenuContent>
                </Menu>
              )}
            </SettingsRow>
          )}
        </SettingsSection>

        <SettingsSection inDialog title={tt("exportInclude")}>
          {format === "apkg" && (
            <>
              <SwitchRow
                label={tr("exporting-include-scheduling-information")}
                checked={scheduling}
                onChange={setScheduling}
              />
              <SwitchRow
                label={tr("exporting-include-deck-configs")}
                checked={scheduling && presets}
                disabled={!scheduling}
                onChange={setPresets}
              />
            </>
          )}
          {isText && (
            <SwitchRow
              label={tr("exporting-include-html-and-media-references")}
              checked={html}
              onChange={setHtml}
            />
          )}
          {format === "notes" && (
            <>
              <SwitchRow label={tr("exporting-include-tags")} checked={tags} onChange={setTags} />
              <SwitchRow label={tr("exporting-include-deck")} checked={withDeck} onChange={setWithDeck} />
              <SwitchRow label={tr("exporting-include-notetype")} checked={withNotetype} onChange={setWithNotetype} />
              <SwitchRow label={tr("exporting-include-guid")} checked={guid} onChange={setGuid} />
            </>
          )}
          {!isText && (
            <>
              <SwitchRow label={tr("exporting-include-media")} checked={media} onChange={setMedia} />
              <SwitchRow label={legacyText.label} hint={legacyText.hint} checked={legacy} onChange={setLegacy} />
            </>
          )}
        </SettingsSection>
      </div>
    </Dialog>
  );
}
