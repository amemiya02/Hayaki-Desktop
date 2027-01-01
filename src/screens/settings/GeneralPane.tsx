// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Settings ▸ General: the interface (language, Appearance, Theme, the main
 * window's zoom), then Hayaki itself (version, updates, data folder, source).
 */
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { useEffect, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";

import { confirm } from "@/components/confirm";
import { SettingsRow, SettingsSection } from "@/components/settings";
import { Button, cn, Segmented, Spinner, Switch } from "@/components/ui";
import { errorMessage } from "@/lib/dom";
import { firstLanguage, t, tr } from "@/lib/i18n";
import { usePrefs } from "@/lib/prefs";
import { checkDataFolder, dataFolder, type DataFolder } from "@/lib/profiles";
import { useApp } from "@/lib/session-store";
import type { HayakiKey } from "@/lib/strings";
import { themeColors, themeNames, themeOrder, themes, type Appearance, type ThemeId } from "@/lib/themes";
import { downloadShare, useUpdates } from "@/lib/updates";
import { useResolvedAppearance } from "@/lib/useAppearance";
import { isMainWindow } from "@/shell/window-bridge";
import { LanguageRow, ZoomRow } from "@/shell/WindowSettings";

import { toMain } from "./to-main";

function themeLabel(id: ThemeId): string {
  const lang = firstLanguage().toLowerCase();
  const names = themeNames[id];
  return lang.startsWith("zh") ? names.zh : lang.startsWith("ja") ? names.ja : names.en;
}

const COLUMNS = 5;

const LIGHT_HEAT_MIX = [28, 50, 74, 100] as const;

/**
 * The ten Themes as swatches: each in the current Appearance with its ground,
 * two ink lines, four 9px calendar steps (`heatDark` in Dark and Black) and a
 * 28x14 accent button. The accent ring marks the chosen one; the arrow keys
 * choose as they move, up and down by a row.
 */
function ThemeSwatches() {
  const theme = usePrefs((s) => s.theme);
  const setTheme = usePrefs((s) => s.setTheme);
  const resolved = useResolvedAppearance();

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const rtl = document.documentElement.dir === "rtl";
    const steps: Record<string, number> = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS };
    let next = -1;
    if (e.key in steps) next = (index + steps[e.key] + themeOrder.length) % themeOrder.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = themeOrder.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setTheme(themeOrder[next]);
    e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={t("settings.theme")} className="grid gap-x-3 gap-y-3" style={{ gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))` }}>
      {themeOrder.map((id, index) => {
        const selected = theme === id;
        const { canvas, accent, ink } = themeColors(id, resolved);
        const heat =
          resolved === "light"
            ? LIGHT_HEAT_MIX.map((pct) => (pct === 100 ? accent : `color-mix(in oklab, ${accent} ${pct}%, var(--surface-3))`))
            : themes[id].heatDark;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => setTheme(id)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className="group rounded-[8px] outline-none"
          >
            <span
              className={cn(
                "flex h-16 flex-col justify-between rounded-[8px] border border-line p-2.5 transition-[border-color] duration-[var(--dur-fast)]",
                "group-focus-visible:outline-2 group-focus-visible:outline-offset-[6px] group-focus-visible:outline-accent",
                selected ? "shadow-[0_0_0_2px_var(--group),0_0_0_4px_var(--accent)]" : "group-hover:border-line-strong",
              )}
              style={{ background: canvas }}
            >
              <span className="block">
                <span className="block h-1 w-[44%] rounded-full" style={{ background: ink }} />
                <span className="mt-1 block h-[3px] w-[28%] rounded-full opacity-35" style={{ background: ink }} />
              </span>
              <span className="flex items-end justify-between gap-1">
                <span className="flex items-center gap-[3px]">
                  {heat.map((step, i) => (
                    <span key={i} className="size-[9px] shrink-0" style={{ background: step, borderRadius: 2 }} />
                  ))}
                </span>
                <span className="h-[14px] w-7 shrink-0 rounded-[4px]" style={{ background: accent }} />
              </span>
            </span>
            <span className={cn("mt-2 block truncate text-caption", selected ? "font-semibold text-ink" : "font-normal text-ink-2")}>{themeLabel(id)}</span>
          </button>
        );
      })}
    </div>
  );
}

function AppearanceRows() {
  const appearance = usePrefs((s) => s.appearance);
  const setAppearance = usePrefs((s) => s.setAppearance);

  const options: { value: Appearance; label: string }[] = [
    { value: "system", label: t("settings.system") },
    { value: "light", label: t("settings.light") },
    { value: "dark", label: t("settings.dark") },
    { value: "black", label: t("settings.black") },
  ];

  return (
    <>
      <SettingsRow label={t("settings.mode")} hint={t("settings.appearanceHint")}>
        <Segmented label={t("settings.mode")} value={appearance} options={options} onChange={setAppearance} />
      </SettingsRow>
      <div className="space-y-2.5 px-(--row-inset) pb-3 pt-2.5">
        <div className="text-control text-ink">{t("settings.theme")}</div>
        <ThemeSwatches />
      </div>
    </>
  );
}

function UpdateRows() {
  const { status, check, download } = useUpdates();
  const autoCheck = usePrefs((s) => s.autoCheckUpdates);
  const setPref = usePrefs((s) => s.set);
  const [notesOpen, setNotesOpen] = useState(false);
  const update = "update" in status ? status.update : undefined;

  const run = (action: () => Promise<unknown>, failed: HayakiKey) => () =>
    void action().catch((error) => toast.error(t(failed), { description: errorMessage(error) }));

  // Installing closes the profile first, with its sync on close, which only
  // the main window runs; the download is shared, so it can install it.
  const install = isMainWindow() ? run(useUpdates.getState().install, "settings.updatesFailed") : () => toMain({ kind: "install-update" });

  const share = status.kind === "downloading" ? downloadShare(status.downloaded, status.total) : null;
  const percent = share === null ? "" : new Intl.NumberFormat(undefined, { style: "percent" }).format(share);

  let hint: string;
  switch (status.kind) {
    case "checking":
      hint = t("settings.updatesChecking");
      break;
    case "latest":
      hint = t("settings.updatesLatest");
      break;
    case "available":
      hint = t("settings.updatesAvailable", { version: status.update.version });
      break;
    case "downloading":
      hint = t("settings.updatesDownloading", { percent });
      break;
    case "ready":
      hint = t("settings.updatesReady");
      break;
    case "installing":
      hint = t("settings.updatesInstalling");
      break;
    case "error":
      hint = status.update ? t("settings.updatesFailed") : t("settings.updatesCheckFailed");
      break;
    default:
      hint = t("settings.updatesHint");
  }

  let action;
  switch (status.kind) {
    case "available":
      action = (
        <Button size="sm" onClick={run(download, "settings.updatesFailed")}>
          {t("settings.updatesDownload")}
        </Button>
      );
      break;
    case "error":
      action = status.update ? (
        <Button size="sm" onClick={run(download, "settings.updatesFailed")}>
          {t("common.retry")}
        </Button>
      ) : (
        <Button size="sm" onClick={run(check, "settings.updatesCheckFailed")}>
          {t("settings.updatesCheck")}
        </Button>
      );
      break;
    case "downloading":
      action = (
        <span
          className="h-1.5 w-28 overflow-hidden rounded-full bg-surface-3"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={share === null ? undefined : Math.round(share * 100)}
        >
          <span
            className={cn("block h-full rounded-full bg-ink-2", share === null && "w-1/3")}
            style={share === null ? undefined : { width: `${share * 100}%` }}
          />
        </span>
      );
      break;
    case "ready":
      action = (
        <Button size="sm" onClick={install}>
          {t("settings.updatesRestart")}
        </Button>
      );
      break;
    case "installing":
    case "checking":
      action = <Spinner />;
      break;
    default:
      action = (
        <Button size="sm" onClick={run(check, "settings.updatesCheckFailed")}>
          {t("settings.updatesCheck")}
        </Button>
      );
  }

  return (
    <>
      <SettingsRow label={t("settings.updates")} hint={<span aria-live="polite">{hint}</span>}>
        <div className="flex shrink-0 items-center gap-1.5">
          {update?.notes && (
            <Button size="sm" aria-expanded={notesOpen} onClick={() => setNotesOpen((o) => !o)}>
              {t("settings.updatesNotes")}
            </Button>
          )}
          {action}
        </div>
      </SettingsRow>
      {notesOpen && update?.notes && (
        <div className="selectable max-h-60 overflow-y-auto whitespace-pre-wrap px-(--row-inset) py-2.5 text-caption leading-relaxed text-ink-2">{update.notes}</div>
      )}
      <SettingsRow label={t("settings.updatesAuto")}>
        <Switch label={t("settings.updatesAuto")} checked={autoCheck} onChange={(v) => setPref("autoCheckUpdates", v)} />
      </SettingsRow>
    </>
  );
}

function DataFolderRow() {
  const [folder, setFolder] = useState<DataFolder | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void dataFolder().then(setFolder, () => setFolder(null));
  }, []);

  /** `path` null is the default folder. */
  const switchTo = async (path: string | null) => {
    const kind = await checkDataFolder(path);
    if (kind === "current") return;
    if (kind === "occupied" || kind === "nested") {
      toast.error(t(kind === "occupied" ? "settings.dataFolderOccupied" : "settings.dataFolderNested"));
      return;
    }
    const copying = kind === "empty";
    const ok = await confirm({
      title: t(copying ? "settings.dataFolderCopyTitle" : "settings.dataFolderUseTitle"),
      message: t(copying ? "settings.dataFolderCopyMessage" : "settings.dataFolderUseMessage", { path: path ?? folder?.defaultPath ?? "" }),
      confirm: t("settings.dataFolderConfirm"),
    });
    if (!ok) return;
    // The main window syncs on close, as switching profiles does, then
    // switches; the app restarts once that is done.
    setBusy(true);
    toMain({ kind: "set-data-folder", path });
  };

  const change = async () => {
    const path = await openDialog({ directory: true, multiple: false, defaultPath: folder?.path });
    if (typeof path === "string") await switchTo(path);
  };

  return (
    <SettingsRow
      label={t("settings.dataFolder")}
      hint={
        <span className="selectable block truncate" title={folder?.path}>
          {folder?.path ?? t("settings.dataFolderHint")}
        </span>
      }
    >
      <div className="flex shrink-0 items-center gap-1.5">
        {folder && !folder.isDefault && (
          <Button size="sm" disabled={busy} onClick={() => void switchTo(null)}>
            {t("settings.dataFolderReset")}
          </Button>
        )}
        <Button size="sm" disabled={!folder} onClick={() => folder && void revealItemInDir(folder.path)}>
          {t("settings.dataFolderShow")}
        </Button>
        <Button size="sm" disabled={busy || !folder} onClick={() => void change()}>
          {t("settings.dataFolderChange")}
        </Button>
      </div>
    </SettingsRow>
  );
}

function AboutSection() {
  const info = useApp((s) => s.info);
  return (
    <SettingsSection title={t("settings.about")}>
      <SettingsRow label="Hayaki" hint={t("settings.aboutHint")}>
        <span className="selectable tabular text-control text-ink-2">{info?.version}</span>
      </SettingsRow>
      <SettingsRow label={t("settings.engine")}>
        <span className="selectable tabular text-control text-ink-2">{info && `Anki ${info.ankiVersion}`}</span>
      </SettingsRow>
      <UpdateRows />
      <DataFolderRow />
      <SettingsRow label={t("settings.source")} hint="AGPL-3.0-or-later">
        <Button size="sm" onClick={() => void openUrl("https://github.com/amemiya02")}>
          GitHub
        </Button>
      </SettingsRow>
    </SettingsSection>
  );
}

export function GeneralPane() {
  return (
    <>
      <SettingsSection title={tr("preferences-user-interface")}>
        <LanguageRow />
        <AppearanceRows />
        <ZoomRow />
      </SettingsSection>
      <AboutSection />
    </>
  );
}
