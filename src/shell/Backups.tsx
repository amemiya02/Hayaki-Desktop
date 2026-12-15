// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Backups of the open profile: the list to restore from, Anki's Open Backup…
 * and Create Backup. Restoring replaces the collection through the core's
 * colpkg import after backing up the current collection
 * (`src-tauri/src/lifecycle.rs`). As in Anki, syncing and backups stay off
 * afterwards until the profile closes.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Archive, FolderOpen } from "lucide-react";
import { toast } from "sonner";

import { confirm } from "@/components/confirm";
import { SettingsNote, SettingsRow, SettingsSection } from "@/components/settings";
import { Button, Spinner } from "@/components/ui";
import { languages, tr, trLabel } from "@/lib/i18n";
import { backupDate, beforeProfileClose, formatSize, type BackupEntry } from "@/lib/lifecycle";
import { resetQueries } from "@/lib/queries";
import { useApp } from "@/lib/session-store";
import { tl } from "@/lib/strings/lifecycle";
import { useSync } from "@/lib/sync";

import { isMainWindow, sendToMain } from "./window-bridge";

const KEY = ["backups"] as const;
const RESTORED_KEY = ["backup-restored"] as const;

const listBackups = () => invoke<BackupEntry[]>("backups_list");

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** Replaces the collection with the backup at `path`, after the person confirms. */
export async function restoreBackup(path: string): Promise<void> {
  const ok = await confirm({
    title: tr("qt-misc-revert-to-backup"),
    message: tr("qt-misc-replace-your-collection-with-an-earlier2", { val: baseName(path) }),
    confirm: tr("qt-misc-revert-to-backup"),
    danger: true,
  });
  if (!ok) return;
  // Anki closes the profile first, which syncs on close. The other windows
  // close before it; an Add window holding text may keep it open.
  if (!(await beforeProfileClose())) return;
  const id = toast.loading(tl("restoring"));
  // As the shell does, from the start of the restore and whatever its outcome:
  // quitting meanwhile must not sync a half-restored collection.
  useSync.setState({ restored: true });
  try {
    await invoke("backup_restore", { path });
    toast.success(tr("qt-misc-automatic-syncing-and-backups-have-been"), { id, duration: 10_000 });
  } catch (error) {
    toast.error(tl("restoreFailed"), { id, description: errorText(error) });
  } finally {
    resetQueries();
  }
}

/** Asks for any `.colpkg`, starting in the profile's backup folder; null if the person cancelled. */
async function chooseBackupFile(): Promise<string | null> {
  const file = await open({
    title: tr("qt-misc-revert-to-backup"),
    multiple: false,
    directory: false,
    defaultPath: useApp.getState().profile?.backupFolder,
    filters: [{ name: "Anki", extensions: ["colpkg"] }],
  });
  return typeof file === "string" ? file : null;
}

/** Anki's Open Backup…: any `.colpkg`, starting in the profile's backup folder. */
export async function openBackup(): Promise<void> {
  const file = await chooseBackupFile();
  if (file) await restoreBackup(file);
}

/**
 * Restoring closes the profile (with its sync on close) and resets every
 * screen, which only the main window can do; another window, such as
 * Settings, hands the request to it. The main window asks first.
 */
function requestRestore(path: string): Promise<void> {
  return isMainWindow() ? restoreBackup(path) : sendToMain({ kind: "restore-backup", path });
}

/** Anki's Create Backup: now, unless nothing changed since the last one. */
export async function createBackupNow(): Promise<void> {
  const id = toast.loading(tr("profiles-creating-backup"));
  try {
    const created = await invoke<boolean>("collection_backup");
    toast.success(created ? tr("profiles-backup-created") : tr("profiles-backup-unchanged"), { id });
  } catch (error) {
    toast.error(tr("profiles-backup-creation-failed", { reason: errorText(error) }), { id });
  }
}

function useDateFormat() {
  return new Intl.DateTimeFormat(languages(), { dateStyle: "medium", timeStyle: "short" });
}

/** The backups of the open profile, newest first, each with Restore. */
export function BackupsSection() {
  const client = useQueryClient();
  const { data, isPending, isError, refetch } = useQuery({ queryKey: KEY, queryFn: listBackups, refetchOnMount: "always" });
  // Read from the shell rather than the sync store, which only the main window loads.
  const { data: restored = false } = useQuery({ queryKey: RESTORED_KEY, queryFn: () => invoke<boolean>("backup_restored") });
  const dates = useDateFormat();

  const refresh = () => {
    void client.invalidateQueries({ queryKey: KEY });
    void client.invalidateQueries({ queryKey: RESTORED_KEY });
  };
  const fail = (error: unknown) => toast.error(errorText(error));

  let body;
  if (isPending) {
    body = (
      <div className="grid h-[88px] place-items-center">
        <Spinner />
      </div>
    );
  } else if (isError || !data) {
    body = (
      <SettingsRow label={tl("loadError")}>
        <Button size="sm" onClick={() => void refetch()}>
          {tl("retry")}
        </Button>
      </SettingsRow>
    );
  } else if (data.length === 0) {
    body = <SettingsNote>{tl("noBackups")}</SettingsNote>;
  } else {
    body = (
      <ul aria-label={tl("backupsTitle")} className="max-h-[320px] divide-y divide-line overflow-y-auto">
        {data.map((backup) => (
          <li key={backup.name} className="flex min-h-[44px] items-center gap-4 px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="tabular text-control text-ink">{dates.format(backupDate(backup.stamp))}</div>
              <div className="tabular text-caption text-ink-2">{formatSize(backup.size, languages())}</div>
            </div>
            <Button
              size="sm"
              aria-label={`${tl("restore")} ${dates.format(backupDate(backup.stamp))}`}
              onClick={() => void requestRestore(backup.path).catch(fail).finally(refresh)}
            >
              {tl("restore")}
            </Button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <SettingsSection title={tl("backupsTitle")}>
      <SettingsNote>{restored ? tr("qt-misc-automatic-syncing-and-backups-have-been") : tl("backupsHint")}</SettingsNote>
      {body}
      <div className="flex gap-2 px-3 py-2">
        <Button size="sm" variant="ghost" onClick={() => void createBackupNow().finally(refresh)}>
          <Archive />
          {trLabel("qt-accel-create-backup")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            void chooseBackupFile()
              .then((file) => (file ? requestRestore(file) : undefined))
              .catch(fail)
              .finally(refresh)
          }
        >
          <FolderOpen />
          {tr("profiles-open-backup")}
        </Button>
      </div>
    </SettingsSection>
  );
}
