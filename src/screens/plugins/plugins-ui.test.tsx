// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui";
import { FROZE } from "@/lib/plugins/host";
import type { InstalledPlugin } from "@/lib/plugins/types";
import { bringsToolbarItems } from "@/shell/toolbar-routes";

import { PluginsScreen } from "./PluginsScreen";

let pluginState: { installed: InstalledPlugin[]; paused: boolean; status: "idle" | "loading" | "ready" | "error"; error: string | null } = {
  installed: [],
  paused: false,
  status: "idle",
  error: null,
};

vi.mock("@/lib/plugins/host", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/plugins/host")>()),
  usePlugins: () => pluginState,
}));

vi.mock("@/shell/toolbar-slot", () => ({
  ToolbarItems: ({ children }: { children: React.ReactNode }) => <div data-toolbar-items>{children}</div>,
}));

const sample: InstalledPlugin[] = [
  {
    id: "com.example.kanji",
    enabled: true,
    error: null,
    failed: null,
    install: "1",
    manifest: {
      id: "com.example.kanji",
      name: "Kanji Helper",
      version: "1.4.2",
      author: "Hayaki",
      description: "Shows stroke order while studying.",
      entry: "index.js",
      permissions: ["collection:read", "ui"],
      network: [],
      panels: [],
    },
  },
  {
    id: "com.example.broken",
    enabled: false,
    error: null,
    failed: FROZE,
    install: "2",
    manifest: {
      id: "com.example.broken",
      name: "Broken Helper",
      version: "0.2.0",
      author: "",
      description: "",
      entry: "index.js",
      permissions: [],
      network: [],
      panels: [],
    },
  },
];

describe("Plugins screen (P-06)", () => {
  afterEach(() => {
    pluginState = { installed: [], paused: false, status: "idle", error: null };
  });

  it("declares toolbar ownership for plugins", () => {
    expect(bringsToolbarItems({ name: "plugins" })).toBe(true);
  });

  it("renders an EmptyState and toolbar Install pull-down when no plugins are installed", () => {
    pluginState = { installed: [], paused: false, status: "ready", error: null };
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <PluginsScreen />
      </TooltipProvider>,
    );
    expect(html).toContain("data-toolbar-items");
    expect(html).toContain("Install");
    expect(html).toContain("No plugins yet");
  });

  it("renders installed plugins as 44px rows in a group with 16px icon, switch and ellipsis menu", () => {
    pluginState = { installed: sample, paused: false, status: "ready", error: null };
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <PluginsScreen />
      </TooltipProvider>,
    );
    expect(html).toContain("data-toolbar-items");
    expect(html).toContain("max-w-[768px]");
    expect(html).not.toContain("mx-auto max-w-[720px]");
    expect(html).toContain("min-h-[44px]");
    expect(html).toContain("text-control font-medium text-ink");
    expect(html).toContain("Kanji Helper");
    expect(html).toContain("1.4.2");
    expect(html).toContain("Broken Helper");
    expect(html).not.toContain("size-9 shrink-0 place-items-center rounded-[8px] bg-accent-soft");
    expect(html).toContain('role="switch"');
    expect(html).toContain("lucide-ellipsis");
  });
});
