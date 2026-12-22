// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import type { ReactNode } from "react";

import { t } from "@/lib/i18n";

import { Button } from "./ui";

/** A titled group of rows in a Settings pane (the grouped form style). Every section reads the same. */
export function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 first:mt-0">
      <h2 className="mb-1.5 px-1 text-control font-semibold text-ink">{title}</h2>
      <div className="divide-y divide-line overflow-hidden rounded-[10px] border border-line bg-surface-2">{children}</div>
    </section>
  );
}

/** One setting: a label, an optional hint under it, and its control at the end. 44px at least. */
export function SettingsRow({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-[44px] items-center gap-4 px-3 py-2">
      <div className="min-w-0 flex-1">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="text-control text-ink">
            {label}
          </label>
        ) : (
          <div className="text-control text-ink">{label}</div>
        )}
        {hint && <div className="mt-0.5 text-pretty text-caption text-ink-2">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

/** A section whose settings could not be read. */
export function SettingsLoadError({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <SettingsRow label={label}>
      <Button size="sm" onClick={onRetry}>
        {t("common.retry")}
      </Button>
    </SettingsRow>
  );
}

/** Running text inside a section, such as the lead-in above a group of settings. */
export function SettingsNote({ children }: { children: ReactNode }) {
  return <div className="text-pretty px-3 py-2.5 text-caption leading-relaxed text-ink-2">{children}</div>;
}
