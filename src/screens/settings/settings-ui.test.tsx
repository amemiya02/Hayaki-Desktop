// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { FluentBundle, FluentResource } from "@fluent/bundle";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui";
import { queryKey as ankiConnectKey, type AnkiConnectSnapshot } from "@/lib/ankiconnect";
import { themes, type ResolvedAppearance } from "@/lib/themes";
import { stripTrailingUnit } from "@/screens/deck-options/controls";
import { AnkiConnectSection } from "@/screens/preferences/AnkiConnectSection";
import { BackupPreferencesSection, EditingPreferencesSections } from "@/screens/preferences";
import { BackupsSection } from "@/shell/Backups";

import { GeneralPane } from "./GeneralPane";
import { ProfilesPane } from "./ProfilesPane";

let resolvedAppearance: ResolvedAppearance = "light";
vi.mock("@/lib/useAppearance", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/useAppearance")>()),
  useResolvedAppearance: () => resolvedAppearance,
}));

const ftl = import.meta.glob<string>(
  ["/vendor/anki/ftl/core/{preferences,scheduling}.ftl", "/vendor/anki/ftl/core-repo/core/{ja,zh-CN}/{preferences,scheduling}.ftl"],
  { query: "?raw", import: "default", eager: true },
);

function bundleFor(lang: "core" | "zh-CN" | "ja") {
  const bundle = new FluentBundle("en", { useIsolating: false });
  for (const [path, source] of Object.entries(ftl)) if (path.split("/").at(-2) === lang) bundle.addResource(new FluentResource(source));
  return (id: string) => bundle.formatPattern(bundle.getMessage(id)!.value!, null, []);
}

function wrap(client: QueryClient, node: React.ReactNode) {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <TooltipProvider>{node}</TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("Settings panes (P-05)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resolvedAppearance = "light";
  });

  it("Theme swatches draw four 9px calendar steps (heatDark in Dark/Black) and a 28x14 accent button", () => {
    vi.stubGlobal("window", {
      location: { search: "?window=settings" },
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    });
    const client = new QueryClient();

    resolvedAppearance = "light";
    const lightHtml = wrap(client, <GeneralPane />);
    expect(lightHtml).toContain("w-[44%]");
    expect(lightHtml).toContain("w-[28%]");
    expect(lightHtml).toContain("size-[9px]");
    expect(lightHtml).toContain("h-[14px] w-7");
    expect(lightHtml).toContain(themes.hayaki.light);

    resolvedAppearance = "dark";
    const darkHtml = wrap(client, <GeneralPane />);
    for (const step of themes.sakura.heatDark) expect(darkHtml).toContain(step);

    resolvedAppearance = "black";
    const blackHtml = wrap(client, <GeneralPane />);
    for (const step of themes.ocean.heatDark) expect(blackHtml).toContain(step);
  });

  it("omits the first heading on panes where it would repeat the tab", () => {
    const client = new QueryClient();
    client.setQueryData(["preferences"], {
      scheduling: {},
      reviewing: {},
      editing: {},
      backups: {},
    });
    const editingHtml = wrap(client, <EditingPreferencesSections />);
    expect((editingHtml.match(/<h2\b/g) ?? []).length).toBe(1);

    const backupsHtml = wrap(client, <BackupPreferencesSection />);
    expect(backupsHtml).not.toContain("<h2");

    const profilesHtml = wrap(client, <ProfilesPane />);
    expect(profilesHtml).not.toContain("<h2");
  });

  it("draws AnkiConnect detail rows only while enabled", () => {
    const offClient = new QueryClient();
    const off: AnkiConnectSnapshot = {
      config: { enabled: false, port: 8765, origins: [], apiKey: "" },
      status: { state: "off" },
    };
    offClient.setQueryData(ankiConnectKey, off);
    const offHtml = wrap(offClient, <AnkiConnectSection />);
    expect(offHtml).not.toContain("ankiconnect-port");
    expect(offHtml).not.toContain("ankiconnect-origin");
    expect(offHtml).not.toContain("ankiconnect-key");

    const onClient = new QueryClient();
    const on: AnkiConnectSnapshot = {
      config: { enabled: true, port: 8765, origins: [], apiKey: "" },
      status: { state: "listening", port: 8765 },
    };
    onClient.setQueryData(ankiConnectKey, on);
    const onHtml = wrap(onClient, <AnkiConnectSection />);
    expect(onHtml).toContain("ankiconnect-port");
    expect(onHtml).toContain("ankiconnect-origin");
    expect(onHtml).toContain("ankiconnect-key");
  });

  it("shows empty lists as one 13px ink-3 row with secondary text-only action buttons", () => {
    const client = new QueryClient();
    client.setQueryData(["backups"], []);
    client.setQueryData(["backup-restored"], false);
    const html = wrap(client, <BackupsSection />);
    expect(html).toContain("text-control text-ink-3");
    expect(html).not.toContain("lucide-archive");
    expect(html).not.toContain("lucide-folder-open");
  });

  it("never repeats a unit in both label and field across en, zh-CN and ja", () => {
    const pairs: [labelKey: string, unitKey: string][] = [
      ["preferences-next-day-starts-at", "preferences-hours-past-midnight"],
      ["preferences-learn-ahead-limit", "preferences-mins"],
      ["preferences-timebox-time-limit", "preferences-mins"],
      ["scheduling-graduating-interval", "scheduling-days"],
      ["scheduling-easy-interval", "scheduling-days"],
      ["scheduling-minimum-interval", "scheduling-days"],
      ["scheduling-maximum-interval", "scheduling-days"],
    ];
    for (const lang of ["core", "zh-CN", "ja"] as const) {
      const tr = bundleFor(lang);
      for (const [labelKey, unitKey] of pairs) {
        const unit = tr(unitKey);
        const label = stripTrailingUnit(tr(labelKey), unit);
        expect(label.includes(`(${unit})`) || label.includes(`（${unit}）`), `${lang}: ${labelKey} repeats ${unit}`).toBe(false);
      }
    }
  });
});
