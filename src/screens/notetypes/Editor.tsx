// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * One Note Type's Fields and Cards (qt/aqt/fields.py and clayout.py) in one
 * screen, headed by the toolbar. Everything is edited on a working copy and
 * written with a single `updateNotetype`.
 */
import { MoreHorizontal, Pencil, RotateCcw, Search, Settings2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { confirm, confirmDiscard } from "@/components/confirm";
import { ToolbarButton } from "@/components/toolbar";
import { Button, Checkbox, Dialog, LateSpinner, LoadError, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Segmented } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { Note } from "@/lib/anki/proto/anki/notes_pb";
import type { Notetype } from "@/lib/anki/proto/anki/notetypes_pb";
import { errorMessage } from "@/lib/dom";
import { t, tr } from "@/lib/i18n";
import { setLeaveGuard, useNav } from "@/lib/nav";
import { tn } from "@/lib/strings/notetypes";
import { ToolbarItems, usePageTitle } from "@/shell/toolbar-slot";

import { CardsTab, type EditingPart } from "./CardsTab";
import { NameDialog, TextArea } from "./dialogs";
import { FieldsTab } from "./FieldsTab";
import { copyNotetype, requiresFullSync, snapshot } from "./model";
import { confirmSchemaChange } from "./schema";

export interface Loaded {
  original: Notetype;
  originalSnapshot: string;
  noteCount: number;
  /** A real Note of this Note Type for the preview, or an empty one. */
  note: Note;
  realNote: boolean;
}

export function NotetypeEditor({ notetypeId, tab }: { notetypeId: bigint; tab?: "fields" | "templates" | "styling" }) {
  const go = useNav((s) => s.go);
  const back = useNav((s) => s.back);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<Notetype | null>(null);
  const workingRef = useRef<Notetype | null>(null);
  const [view, setView] = useState<"fields" | "cards">(tab === "fields" || tab === undefined ? "fields" : "cards");
  const [part, setPart] = useState<EditingPart>(tab === "styling" ? "styling" : "front");
  const [saving, setSaving] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [latexOpen, setLatexOpen] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const nt = await core.getNotetype({ ntid: notetypeId });
      const ids = await core.searchNotes({ search: `mid:${notetypeId}`, order: { value: { case: "none", value: {} } } });
      const realNote = ids.ids.length > 0;
      const note = realNote ? await core.getNote({ nid: ids.ids[0] }) : await core.newNote({ ntid: notetypeId });
      const copy = copyNotetype(nt);
      workingRef.current = copy;
      setWorking(copy);
      setLoaded({ original: nt, originalSnapshot: snapshot(nt), noteCount: ids.ids.length, note, realNote });
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [notetypeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const update = useCallback((fn: (nt: Notetype) => Notetype) => {
    if (!workingRef.current) return;
    workingRef.current = fn(workingRef.current);
    setWorking(workingRef.current);
  }, []);

  const dirty = useMemo(() => !!working && !!loaded && snapshot(working) !== loaded.originalSnapshot, [working, loaded]);
  const fullSync = useMemo(() => !!working && !!loaded && requiresFullSync(loaded.original, working), [working, loaded]);

  const removeGuard = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!dirty) return;
    const remove = setLeaveGuard(() => confirmDiscard(tn("discardLead")));
    removeGuard.current = remove;
    return () => {
      remove();
      if (removeGuard.current === remove) removeGuard.current = null;
    };
  }, [dirty]);

  const leaveNow = useCallback(() => {
    removeGuard.current?.();
    removeGuard.current = null;
    back();
  }, [back]);

  const commitEditing = async () => {
    if (document.activeElement instanceof HTMLElement && document.activeElement.tagName === "INPUT") document.activeElement.blur();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  const save = async () => {
    if (saving || !loaded) return;
    await commitEditing();
    const current = workingRef.current;
    if (!current || snapshot(current) === loaded.originalSnapshot) return;
    if (requiresFullSync(loaded.original, current) && !(await confirmSchemaChange(tr("actions-save"), tr("actions-save")))) return;
    setSaving(true);
    try {
      await core.updateNotetype(current);
      toast.success(tr("card-templates-changes-saved"));
      leaveNow();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const leave = async () => {
    await commitEditing();
    const current = workingRef.current;
    if (current && loaded && snapshot(current) !== loaded.originalSnapshot) {
      if (await confirmDiscard(tn("discardLead"))) leaveNow();
    } else {
      leaveNow();
    }
  };

  const restoreStock = async () => {
    if (!working) return;
    const kind = working.config?.originalStockKind ?? 0;
    if (!kind) {
      toast.error(tn("restoreUnavailable"));
      return;
    }
    const ok = await confirm({
      title: tr("card-templates-restore-to-default"),
      message: tr("card-templates-restore-to-default-confirmation").replace(/\s+/g, " "),
      confirm: tr("card-templates-restore-to-default"),
      danger: true,
    });
    if (!ok) return;
    try {
      await core.restoreNotetypeToStock({ notetypeId: { ntid: working.id } });
      toast.success(tr("card-templates-restored-to-default"));
      leaveNow();
    } catch (e) {
      toast.error(errorMessage(e));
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

  const summary = working
    ? [
        working.fields.length === 1 ? tn("fieldCountOne") : tn("fieldCount", { count: working.fields.length }),
        working.templates.length === 1 ? tn("cardTypeCountOne") : tn("cardTypeCount", { count: working.templates.length }),
      ].join(" · ")
    : null;

  usePageTitle({
    title: working?.name,
    subtitle: saving ? tn("saving") : summary,
    edited: !!working && !saving && dirty,
  });

  const toolbar = (
    <ToolbarItems>
      {working && (
        <>
          <Segmented
            size="sm"
            label={tr("notetypes-notetype")}
            value={view}
            options={[
              { value: "fields", label: tr("notetypes-fields") },
              { value: "cards", label: tr("notetypes-cards") },
            ]}
            onChange={setView}
          />
          <Menu>
            <MenuTrigger asChild>
              <ToolbarButton iconOnly label={tn("actionsFor", { name: working.name })} disabled={saving}>
                <MoreHorizontal />
              </ToolbarButton>
            </MenuTrigger>
            <MenuContent sideOffset={8}>
              <MenuItem onSelect={() => setRenaming(true)}>
                <Pencil />
                {tr("actions-rename")}
              </MenuItem>
              <MenuItem onSelect={() => setLatexOpen(true)}>
                <Settings2 />
                {tr("notetypes-options")}
              </MenuItem>
              <MenuItem onSelect={() => go({ name: "browse", search: `"note:${working.name.replace(/["\\*_]/g, (c) => `\\${c}`)}"` })}>
                <Search />
                {tn("showNotes")}
              </MenuItem>
              <MenuSeparator />
              <MenuItem danger onSelect={() => void restoreStock()}>
                <RotateCcw />
                {tr("actions-with-ellipsis", { action: tr("card-templates-restore-to-default") })}
              </MenuItem>
            </MenuContent>
          </Menu>
        </>
      )}
      {dirty && (
        <ToolbarButton disabled={saving} onClick={() => void leave()}>
          {tr("actions-discard")}
        </ToolbarButton>
      )}
      <ToolbarButton
        prominent
        label={tr("actions-save")}
        keys="Ctrl+Enter"
        busy={saving}
        disabled={!working || !dirty || saving}
        onClick={() => void save()}
      >
        {tr("actions-save")}
      </ToolbarButton>
    </ToolbarItems>
  );

  if (error) {
    return (
      <>
        {toolbar}
        <LoadError title={tn("loadFailed")} error={error} onRetry={() => void load()} onClose={back} />
      </>
    );
  }

  if (!loaded || !working) {
    return (
      <>
        {toolbar}
        <div role="status" aria-label={t("common.loading")} className="grid h-full place-items-center">
          <LateSpinner className="size-5" />
        </div>
      </>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {toolbar}
      <span role="status" className="sr-only">
        {saving && tn("saving")}
      </span>

      <div className="min-h-0 flex-1 basis-0">
        {view === "fields" ? (
          <FieldsTab working={working} original={loaded.original} noteCount={loaded.noteCount} dirty={dirty} fullSync={fullSync} update={update} />
        ) : (
          <CardsTab working={working} loaded={loaded} dirty={dirty} fullSync={fullSync} update={update} part={part} onPart={setPart} />
        )}
      </div>

      <NameDialog
        open={renaming}
        title={tr("actions-rename")}
        label={tr("actions-new-name")}
        initial={working.name}
        onClose={() => setRenaming(false)}
        onSubmit={(name) => {
          setRenaming(false);
          update((nt) => {
            const next = copyNotetype(nt);
            next.name = name.trim();
            return next;
          });
        }}
      />
      {latexOpen && working.config && (
        <LatexOptionsDialog
          name={working.name}
          initial={{ pre: working.config.latexPre, post: working.config.latexPost, svg: working.config.latexSvg }}
          onClose={() => setLatexOpen(false)}
          onSave={(value) => {
            setLatexOpen(false);
            update((nt) => {
              const next = copyNotetype(nt);
              if (next.config) {
                next.config.latexPre = value.pre;
                next.config.latexPost = value.post;
                next.config.latexSvg = value.svg;
              }
              return next;
            });
          }}
        />
      )}
    </div>
  );
}

function LatexOptionsDialog({
  name,
  initial,
  onClose,
  onSave,
}: {
  name: string;
  initial: { pre: string; post: string; svg: boolean };
  onClose: () => void;
  onSave: (value: { pre: string; post: string; svg: boolean }) => void;
}) {
  const [value, setValue] = useState(initial);
  const changed = value.pre !== initial.pre || value.post !== initial.post || value.svg !== initial.svg;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tr("actions-options-for", { val: name })}
      width={560}
      footer={
        <>
          <Button onClick={onClose}>{tr("actions-cancel")}</Button>
          <Button variant="primary" disabled={!changed} onClick={() => onSave(value)}>
            {tr("actions-save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-1">
        <p className="text-caption font-semibold text-ink-2">{tn("latex")}</p>
        <TextArea label={tr("notetypes-header")} value={value.pre} mono rows={7} onChange={(pre) => setValue((v) => ({ ...v, pre }))} />
        <TextArea label={tr("notetypes-footer")} value={value.post} mono rows={3} onChange={(post) => setValue((v) => ({ ...v, post }))} />
        <Checkbox checked={value.svg} onChange={(svg) => setValue((v) => ({ ...v, svg }))}>
          {tr("notetypes-create-scalable-images-with-dvisvgm")}
        </Checkbox>
      </div>
    </Dialog>
  );
}
