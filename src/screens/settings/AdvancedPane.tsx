// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Settings ▸ Advanced: the AnkiConnect server, and the collection's tools.
 * The tools open screens and dialogs of the main window, so each is sent to
 * it (Tools menu items do the same from the menu bar).
 */
import { SettingsOpenRow, SettingsSection } from "@/components/settings";
import { t, tr, trLabel } from "@/lib/i18n";
import { tp as tpl } from "@/lib/strings/plugins";
import { tp } from "@/lib/strings/preferences";
import { AnkiConnectSection } from "@/screens/preferences/AnkiConnectSection";
import type { MainMessage } from "@/shell/window-bridge";

import { toMain } from "./to-main";

/** A row that hands an action to the main window. */
function ActionRow({ message, ...row }: { label: string; hint?: string; keys?: string; message: MainMessage }) {
  return <SettingsOpenRow {...row} onClick={() => toMain(message)} />;
}

export function AdvancedPane() {
  return (
    <>
      <AnkiConnectSection />

      <SettingsSection title={t("settings.collection")} note={tp("mainWindowHint")}>
        <ActionRow label={tr("qt-misc-manage-note-types")} keys="Ctrl+Shift+N" message={{ kind: "navigate", route: { name: "notetypes" } }} />
        <ActionRow label={tpl("title")} hint={tpl("manageHint")} message={{ kind: "navigate", route: { name: "plugins" } }} />
        <ActionRow label={trLabel("qt-accel-check-database")} message={{ kind: "check-database" }} />
        <ActionRow label={trLabel("qt-accel-check-media")} message={{ kind: "check-media" }} />
        <ActionRow label={`${tr("actions-empty-cards")}…`} message={{ kind: "empty-cards" }} />
      </SettingsSection>

      <SettingsSection title={tr("preferences-import-export")}>
        <ActionRow label={`${trLabel("qt-accel-import")}…`} keys="Ctrl+Shift+I" message={{ kind: "import" }} />
        <ActionRow label={`${trLabel("qt-accel-export")}…`} keys="Ctrl+E" message={{ kind: "export" }} />
      </SettingsSection>
    </>
  );
}
