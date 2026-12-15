// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Settings ▸ Sync: the profile's AnkiWeb account and Anki's Syncing
 * preferences. The main window owns syncing (its sync store, the sign-in and
 * full-sync dialogs, the sync on close), so this pane only reads what the
 * shell stores and sends every change to the main window, which writes it.
 * It reads again whenever the window comes forward (SettingsWindow).
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { RefreshCw, ScrollText } from "lucide-react";

import { SettingsRow, SettingsSection } from "@/components/settings";
import { Button, Spinner, Switch } from "@/components/ui";
import { t, tr } from "@/lib/i18n";
import { useApp } from "@/lib/session-store";
import { tp } from "@/lib/strings/preferences";
import type { SyncAccount, SyncPrefs } from "@/lib/sync";

import { toMain } from "./to-main";

interface SyncSettings {
  account: SyncAccount | null;
  prefs: SyncPrefs;
}

const syncSettingsKey = (profile: string | undefined) => ["sync-settings", profile] as const;

function useSyncSettings() {
  const profile = useApp((s) => s.profile?.id);
  return useQuery({
    queryKey: syncSettingsKey(profile),
    enabled: !!profile,
    queryFn: async (): Promise<SyncSettings> => {
      const [account, prefs] = await Promise.all([
        invoke<SyncAccount | null>("sync_account_get", { profile }),
        invoke<SyncPrefs>("sync_prefs_get", { profile }),
      ]);
      return { account, prefs };
    },
  });
}

export function SyncPane() {
  const client = useQueryClient();
  const profile = useApp((s) => s.profile?.id);
  const { data, isPending } = useSyncSettings();

  /** Shows the change at once; the main window writes it. */
  const change = (patch: Partial<SyncSettings>) => {
    client.setQueryData<SyncSettings>(syncSettingsKey(profile), (old) => (old ? { ...old, ...patch } : old));
  };
  const setPrefs = (prefs: Partial<SyncPrefs>) => {
    if (data) change({ prefs: { ...data.prefs, ...prefs } });
    toMain({ kind: "sync-prefs", prefs });
  };

  if (isPending || !data) {
    return (
      <SettingsSection title={tr("preferences-account")}>
        <div className="grid h-[88px] place-items-center">
          <Spinner />
        </div>
      </SettingsSection>
    );
  }

  const { account, prefs } = data;
  let accountHint;
  if (!account) accountHint = tr("preferences-ankiweb-intro");
  else if (account.endpoint) {
    accountHint = <span className="selectable break-all">{`${tr("preferences-custom-sync-url")} · ${account.currentEndpoint ?? account.endpoint}`}</span>;
  }

  return (
    <>
      <SettingsSection title={tr("preferences-account")}>
        <SettingsRow label={account ? t("sync.signedInAs", { name: account.username }) : tr("preferences-not-logged-in")} hint={accountHint}>
          {account ? (
            <Button
              size="sm"
              onClick={() => {
                change({ account: null });
                toMain({ kind: "sign-out" });
              }}
            >
              {tr("sync-log-out-button")}
            </Button>
          ) : (
            // The main window's Sync asks for the account first.
            <Button size="sm" onClick={() => toMain({ kind: "sync" })}>
              {tr("sync-sign-in")}
            </Button>
          )}
        </SettingsRow>
        {account && (
          <SettingsRow label={tr("qt-misc-sync")} hint={tp("syncNowHint")}>
            <Button size="sm" variant="primary" onClick={() => toMain({ kind: "sync" })}>
              <RefreshCw />
              {tp("syncNow")}
            </Button>
          </SettingsRow>
        )}
      </SettingsSection>

      <SettingsSection title={tr("preferences-network")}>
        <SettingsRow label={tr("preferences-automatically-sync-on-profile-openclose")}>
          <Switch label={tr("preferences-automatically-sync-on-profile-openclose")} checked={prefs.autoSync} onChange={(v) => setPrefs({ autoSync: v })} />
        </SettingsRow>
        <SettingsRow label={tr("preferences-synchronize-audio-and-images-too")}>
          <Switch label={tr("preferences-synchronize-audio-and-images-too")} checked={prefs.syncMedia} onChange={(v) => setPrefs({ syncMedia: v })} />
        </SettingsRow>
        <SettingsRow label={tr("sync-media-log-title")}>
          <Button size="sm" onClick={() => toMain({ kind: "media-log" })}>
            <ScrollText />
            {tr("sync-media-log-button")}
          </Button>
        </SettingsRow>
      </SettingsSection>
    </>
  );
}
