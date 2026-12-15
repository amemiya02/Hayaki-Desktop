// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The Settings window's panes (REDESIGN-DESKTOP.md §7.6) and what each holds. */
import { Archive, Cloud, GraduationCap, PenLine, Settings, SlidersHorizontal, UserRound, type LucideIcon } from "lucide-react";

import { t, tr } from "@/lib/i18n";
import { tp } from "@/lib/strings/preferences";
import { BackupPreferencesSection, EditingPreferencesSections, StudyPreferencesSections } from "@/screens/preferences";
import { RwkvSection } from "@/screens/preferences/RwkvSection";
import { BackupsSection } from "@/shell/Backups";
import type { SettingsPane } from "@/shell/window-bridge";

import { AdvancedPane } from "./AdvancedPane";
import { GeneralPane } from "./GeneralPane";
import { ProfilesPane } from "./ProfilesPane";
import { SyncPane } from "./SyncPane";

/** In toolbar order, which is `PANE_ORDER`'s. */
export const PANES: readonly { id: SettingsPane; icon: LucideIcon; label: () => string }[] = [
  { id: "general", icon: Settings, label: () => tr("preferences-general") },
  { id: "study", icon: GraduationCap, label: () => t("settings.study") },
  { id: "editing", icon: PenLine, label: () => tr("preferences-editing") },
  { id: "sync", icon: Cloud, label: () => tr("qt-misc-sync") },
  { id: "backups", icon: Archive, label: () => tr("preferences-backups") },
  { id: "profiles", icon: UserRound, label: () => t("settings.profiles") },
  { id: "advanced", icon: SlidersHorizontal, label: () => tp("advanced") },
];

export function paneLabel(pane: SettingsPane): string {
  return (PANES.find((p) => p.id === pane) ?? PANES[0]).label();
}

export function PaneContent({ pane }: { pane: SettingsPane }) {
  switch (pane) {
    case "general":
      return <GeneralPane />;
    case "study":
      return (
        <>
          <StudyPreferencesSections />
          <RwkvSection />
        </>
      );
    case "editing":
      return <EditingPreferencesSections />;
    case "sync":
      return <SyncPane />;
    case "backups":
      return (
        <>
          <BackupPreferencesSection />
          <BackupsSection />
        </>
      );
    case "profiles":
      return <ProfilesPane />;
    case "advanced":
      return <AdvancedPane />;
  }
}
