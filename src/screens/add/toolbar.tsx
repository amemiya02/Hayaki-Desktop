// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The Add window's toolbar (DESIGN.md › Layout): a 52 px band that moves the
 * window and leaves room for the macOS traffic lights.
 */
import type { ReactNode } from "react";

export function WindowToolbar({ children }: { children: ReactNode }) {
  return (
    <header
      data-tauri-drag-region
      className="flex h-[52px] shrink-0 items-center gap-1.5 border-b border-line bg-surface-2 ps-[calc(var(--traffic-inset)+8px)] pe-3"
    >
      {children}
    </header>
  );
}

/** The flexible space between the leading and trailing items; it moves the window too. */
export function ToolbarSpace() {
  return <div data-tauri-drag-region className="h-full min-w-2 flex-1" />;
}
