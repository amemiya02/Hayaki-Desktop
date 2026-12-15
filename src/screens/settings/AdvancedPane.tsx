// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Settings ▸ Advanced: the AnkiConnect server, and the collection's tools.
 * The tools open screens and dialogs of the main window, so each is sent to
 * it (Tools menu items do the same from the menu bar).
 */
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { SettingsNote, SettingsSection } from "@/components/settings";
import { t, tr, trLabel } from "@/lib/i18n";
import { tp as tpl } from "@/lib/strings/plugins";
import { tp } from "@/lib/strings/preferences";
import { AnkiConnectSection } from "@/screens/preferences/AnkiConnectSection";
import type { MainMessage } from "@/shell/window-bridge";
import { displayChord } from "@/shell/shortcuts";

import { toMain } from "./to-main";

/** A row that hands an action to the main window. The whole row is the button. */
function ActionRow({ label, hint, chord, message }: { label: string; hint?: string; chord?: string; message: MainMessage }) {
  return (
    <button
      type="button"
      onClick={() => toMain(message)}
      className="flex min-h-[44px] w-full items-center gap-4 px-3 py-2 text-start outline-none transition-colors duration-[var(--dur-fast)] hover:bg-surface-3 focus-visible:shadow-ring-inset"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-control text-ink">{label}</span>
        {hint && <span className="mt-0.5 block text-pretty text-caption text-ink-2">{hint}</span>}
      </span>
      {chord && <span className="tabular shrink-0 text-caption text-ink-3">{displayChord(chord)}</span>}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3 rtl:rotate-180" />
    </button>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-line">{children}</div>;
}

export function AdvancedPane() {
  return (
    <>
      <AnkiConnectSection />

      <SettingsSection title={t("settings.collection")}>
        <SettingsNote>{tp("mainWindowHint")}</SettingsNote>
        <Rows>
          <ActionRow label={tr("qt-misc-manage-note-types")} chord="Ctrl+Shift+N" message={{ kind: "navigate", route: { name: "notetypes" } }} />
          <ActionRow label={tpl("title")} hint={tpl("manageHint")} message={{ kind: "navigate", route: { name: "plugins" } }} />
          <ActionRow label={trLabel("qt-accel-check-database")} message={{ kind: "check-database" }} />
          <ActionRow label={trLabel("qt-accel-check-media")} message={{ kind: "check-media" }} />
          <ActionRow label={`${tr("actions-empty-cards")}…`} message={{ kind: "empty-cards" }} />
        </Rows>
      </SettingsSection>

      <SettingsSection title={tr("preferences-import-export")}>
        <Rows>
          <ActionRow label={`${trLabel("qt-accel-import")}…`} chord="Ctrl+Shift+I" message={{ kind: "import" }} />
          <ActionRow label={`${trLabel("qt-accel-export")}…`} chord="Ctrl+E" message={{ kind: "export" }} />
        </Rows>
      </SettingsSection>
    </>
  );
}
