// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Importing a Deck package (`.apkg`): upstream's options
 * (ts/routes/import-anki-package), then progress, then the import log.
 */
import { useEffect, useState, type ReactNode } from "react";

import { SettingsSection } from "@/components/settings";
import { Button, Dialog, Radio, Spinner } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import { ImportAnkiPackageUpdateCondition as Update, type ImportAnkiPackageOptions, type ImportResponse, type ImportResponse_Note } from "@/lib/anki/proto/anki/import_export_pb";
import { CoreError } from "@/lib/anki/transport";
import { errorMessage } from "@/lib/dom";
import { t, tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { ti } from "@/lib/strings/import";
import { HelpButton, Switch } from "@/screens/deck-options/controls";

import { fileName } from "./csv";
import { ImportLog } from "./ImportLog";
import { notesSearch } from "./log";
import { withImportProgress } from "./progress";

const UPDATE_CHOICES: [Update, string][] = [
  [Update.IF_NEWER, "importing-update-if-newer"],
  [Update.ALWAYS, "importing-update-always"],
  [Update.NEVER, "importing-update-never"],
];

type Phase = { name: "options" } | { name: "importing"; progress: string } | { name: "done"; response: ImportResponse } | { name: "failed"; message: string };

function SwitchRow({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="group/row flex min-h-[44px] items-center gap-4 px-(--row-inset) py-1.5">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <span
          onPointerDown={(e) => {
            if (open) e.preventDefault();
          }}
          onClick={() => setOpen((o) => !o)}
          className="text-control font-normal text-ink"
        >
          {label}
        </span>
        <HelpButton title={label} text={help} open={open} onOpenChange={setOpen} />
      </div>
      {children}
    </div>
  );
}

function RadioRow({
  label,
  help,
  value,
  onChange,
}: {
  label: string;
  help: string;
  value: Update;
  onChange: (value: Update) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="group/row px-(--row-inset) py-2.5">
      <div className="mb-1.5 flex items-center gap-1">
        <span
          onPointerDown={(e) => {
            if (open) e.preventDefault();
          }}
          onClick={() => setOpen((o) => !o)}
          className="text-control font-normal text-ink"
        >
          {label}
        </span>
        <HelpButton title={label} text={help} open={open} onOpenChange={setOpen} />
      </div>
      <Radio
        label={label}
        value={value}
        options={UPDATE_CHOICES.map(([choice, key]) => ({ value: choice, label: tr(key) }))}
        onChange={onChange}
        className="-mx-2"
      />
    </div>
  );
}

export function PackageImportDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const go = useNav((s) => s.go);
  const [options, setOptions] = useState<ImportAnkiPackageOptions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ name: "options" });

  useEffect(() => {
    let live = true;
    core
      .getImportAnkiPackagePresets()
      .then((presets) => live && setOptions(presets))
      .catch((e: unknown) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, []);

  const patch = (changes: Partial<ImportAnkiPackageOptions>) => setOptions((o) => (o ? { ...o, ...changes } : o));

  const run = async () => {
    if (!options) return;
    setPhase({ name: "importing", progress: tr("importing-importing-file") });
    try {
      const response = await withImportProgress(
        () => core.importAnkiPackage({ packagePath: path, options }, { origin: "import" }),
        (progress) => setPhase((p) => (p.name === "importing" ? { name: "importing", progress } : p)),
      );
      setPhase({ name: "done", response });
    } catch (error) {
      if (error instanceof CoreError && error.isInterrupted) setPhase({ name: "options" });
      else setPhase({ name: "failed", message: errorMessage(error) });
    }
  };

  const browse = (notes: ImportResponse_Note[]) => {
    onClose();
    go({ name: "browse", search: notesSearch(notes) });
  };

  const importing = phase.name === "importing";
  const footer =
    phase.name === "options" ? (
      <>
        <Button onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" disabled={!options} onClick={() => void run()}>
          {tr("actions-import")}
        </Button>
      </>
    ) : importing ? (
      <Button onClick={() => void core.setWantsAbort()}>{tr("actions-cancel")}</Button>
    ) : (
      <Button onClick={onClose}>{tr("actions-close")}</Button>
    );

  return (
    <Dialog
      open
      // An import in progress cannot be dismissed; it can be stopped.
      onOpenChange={(o) => !o && !importing && onClose()}
      title={phase.name === "done" ? tr("importing-import-log") : ti("packageTitle", { name: fileName(path) })}
      width={phase.name === "done" ? 680 : 520}
      footer={footer}
    >
      {phase.name === "importing" ? (
        <div className="flex h-[160px] flex-col items-center justify-center gap-4" aria-busy="true">
          <Spinner className="size-5" />
          <p className="tabular text-control text-ink-2" aria-live="polite">
            {phase.progress}
          </p>
        </div>
      ) : phase.name === "done" ? (
        <ImportLog response={phase.response} onBrowse={browse} maxTableHeight={300} inDialog />
      ) : phase.name === "failed" ? (
        <div className="flex flex-col gap-2 py-2">
          <p className="text-control font-semibold text-ink">{t("import.failed")}</p>
          <p className="selectable whitespace-pre-line text-control text-ink-2">{phase.message}</p>
        </div>
      ) : loadError ? (
        <p className="selectable py-2 text-control text-danger">{loadError}</p>
      ) : !options ? (
        <div className="grid h-[200px] place-items-center">
          <Spinner className="size-5" />
        </div>
      ) : (
        <div className="flex flex-col gap-4 pb-1">
          <SettingsSection inDialog>
            <SwitchRow label={tr("importing-also-import-progress")} help={tr("importing-include-reviews-help")}>
              <Switch label={tr("importing-also-import-progress")} checked={options.withScheduling} onChange={(withScheduling) => patch({ withScheduling })} />
            </SwitchRow>
            <SwitchRow label={tr("importing-with-deck-configs")} help={tr("importing-with-deck-configs-help")}>
              <Switch label={tr("importing-with-deck-configs")} checked={options.withDeckConfigs} onChange={(withDeckConfigs) => patch({ withDeckConfigs })} />
            </SwitchRow>
          </SettingsSection>
          <SettingsSection inDialog title={tr("importing-updates")}>
            <SwitchRow label={tr("importing-merge-notetypes")} help={tr("importing-merge-notetypes-help")}>
              <Switch label={tr("importing-merge-notetypes")} checked={options.mergeNotetypes} onChange={(mergeNotetypes) => patch({ mergeNotetypes })} />
            </SwitchRow>
            <RadioRow
              label={tr("importing-update-notes")}
              help={tr("importing-update-notes-help")}
              value={options.updateNotes}
              onChange={(updateNotes) => patch({ updateNotes })}
            />
            <RadioRow
              label={tr("importing-update-notetypes")}
              help={tr("importing-update-notetypes-help")}
              value={options.updateNotetypes}
              onChange={(updateNotetypes) => patch({ updateNotetypes })}
            />
          </SettingsSection>
        </div>
      )}
    </Dialog>
  );
}
