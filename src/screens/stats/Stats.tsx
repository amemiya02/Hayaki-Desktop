// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Statistics, rebuilt natively from Anki's graphs page. Every figure comes
 * from the core's GraphsResponse and is bucketed as upstream's TypeScript does.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertCircle, Layers, Library, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button, Menu, MenuCheckItem, MenuContent, MenuLabel, MenuSeparator, MenuTrigger, PromptDialog, Segmented, SubMenu } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import { deckSearch, isTyping } from "@/lib/dom";
import { trLabel, tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";
import { queryClient, useCurrentDeck } from "@/lib/queries";
import { ts } from "@/lib/strings/stats";
import { LateSpinner, PopUpButton, toolSegmented } from "@/screens/browse/toolbar";
import { handledByPage } from "@/shell/accelerators-hook";
import { ToolbarItems } from "@/shell/toolbar-slot";

import { daysToRevlogRange, type GraphRange } from "./data";
import { capitalize, MONTH, timeSpan, YEAR } from "./format";
import {
  AddedSection,
  ButtonsSection,
  CalendarSection,
  CardCountsSection,
  DifficultySection,
  EaseSection,
  FutureDueSection,
  HoursSection,
  IntervalsSection,
  RetrievabilitySection,
  ReviewsSection,
  StabilitySection,
  TodaySection,
  TrueRetentionSection,
  type Prefs,
  type SectionProps,
} from "./sections";

type Scope = "deck" | "collection" | "custom";

const PREFS_KEY = ["stats", "prefs"] as const;

export function StatsScreen({ deckId }: { deckId?: bigint }) {
  const go = useNav((s) => s.go);
  const [scope, setScope] = useState<Scope>("deck");
  const [custom, setCustom] = useState("");
  const [range, setRange] = useState<GraphRange>("month");
  const [chosenId, setChosenId] = useState<bigint | undefined>(deckId);
  const [searching, setSearching] = useState(false);
  useEffect(() => setChosenId(deckId), [deckId]);

  // ⌘F (Ctrl+F) and Edit ▸ Find open the search, as the toolbar's search field does elsewhere.
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.ctrlKey && e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "f") return;
      if (handledByPage(e) || isTyping(e.target, e) || document.querySelector("[role=dialog], [role=menu]")) return;
      e.preventDefault();
      setSearching(true);
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const { data: decks } = useQuery({
    queryKey: ["stats", "deckNames"],
    queryFn: async () =>
      (await core.getDeckNames({ skipEmptyDefault: true, includeFiltered: true })).entries.map((e) => ({ id: e.id, name: e.name })),
  });
  const { data: current } = useCurrentDeck();
  const selectedId = chosenId ?? current?.id;
  const deckName = decks?.find((d) => d.id === selectedId)?.name;

  const deckQuery = chosenId === undefined ? "deck:current" : deckName ? deckSearch(deckName) : null;
  const search = scope === "deck" ? deckQuery : scope === "collection" ? "" : custom;
  const days = range === "all" ? 0 : 365;
  const revlogRange = daysToRevlogRange(days);

  const prefsQuery = useQuery({ queryKey: PREFS_KEY, queryFn: () => core.getGraphPreferences() });
  const graphs = useQuery({
    queryKey: ["stats", "graphs", search, days],
    queryFn: () => core.graphs({ search: search!, days }),
    enabled: search !== null,
    placeholderData: keepPreviousData,
  });

  const setPref = useCallback(<K extends keyof Prefs>(key: K, value: Prefs[K]) => {
    const old = queryClient.getQueryData<Awaited<ReturnType<typeof core.getGraphPreferences>>>(PREFS_KEY);
    if (!old) return;
    const next = { ...old, [key]: value };
    queryClient.setQueryData(PREFS_KEY, next);
    void core.setGraphPreferences(next);
  }, []);

  const browse = useCallback(
    (query: string) => {
      const base = (search ?? "").trim();
      const combined = base ? `(${base}) ${query}` : query;
      go({ name: "browse", search: combined.trim() });
    },
    [go, search],
  );

  /** Anki's search field on the graphs page: a Deck's own search or an empty one go back to those scopes. */
  const applySearch = (value: string) => {
    const text = value.trim();
    if (text === "deck:current" || (deckQuery !== null && text === deckQuery)) setScope("deck");
    else if (text === "") setScope("collection");
    else {
      setCustom(text);
      setScope("custom");
    }
  };

  const periods: { value: GraphRange; label: string }[] = [
    { value: "month", label: capitalize(timeSpan(MONTH)) },
    { value: "threeMonths", label: capitalize(timeSpan(3 * MONTH)) },
    { value: "year", label: capitalize(timeSpan(YEAR)) },
    { value: "all", label: capitalize(tr("statistics-range-all-time")) },
  ];

  const data = graphs.data;
  const prefs = prefsQuery.data;

  let body;
  if (graphs.isError) {
    body = (
      <div className="flex flex-col items-center rounded-[12px] border border-line bg-surface px-6 py-12 text-center @min-[1280px]:col-span-2">
        <AlertCircle className="size-5 text-danger" />
        <p className="mt-3 text-body font-medium text-ink">{ts("loadError")}</p>
        <p className="selectable mt-1 max-w-[60ch] text-control text-ink-2">{(graphs.error as Error).message}</p>
        <Button className="mt-4" size="sm" onClick={() => void graphs.refetch()}>
          {ts("retry")}
        </Button>
      </div>
    );
  } else if (!data || !prefs) {
    // The graphs arrive in a moment: nothing for half a second, then a spinner.
    body = (
      <div className="grid min-h-[240px] place-items-center @min-[1280px]:col-span-2">
        <LateSpinner className="size-5" />
      </div>
    );
  } else {
    const props: SectionProps = {
      data,
      range,
      revlogRange,
      prefs: {
        calendarFirstDayOfWeek: prefs.calendarFirstDayOfWeek,
        cardCountsSeparateInactive: prefs.cardCountsSeparateInactive,
        futureDueShowBacklog: prefs.futureDueShowBacklog,
      },
      setPref,
      browse,
    };
    body = (
      <>
        <TodaySection {...props} />
        <FutureDueSection {...props} />
        <ReviewsSection {...props} />
        <CalendarSection {...props} />
        <CardCountsSection {...props} />
        <IntervalsSection {...props} />
        {data.fsrs ? (
          <>
            <StabilitySection {...props} />
            <DifficultySection {...props} />
            <RetrievabilitySection {...props} />
          </>
        ) : (
          <EaseSection {...props} />
        )}
        <TrueRetentionSection {...props} />
        <HoursSection {...props} />
        <ButtonsSection {...props} />
        <AddedSection {...props} />
      </>
    );
  }

  const scopeLabel =
    scope === "deck"
      ? { label: capitalize(tr("statistics-range-deck")), value: deckName ?? ts("currentDeck") }
      : scope === "collection"
        ? { label: capitalize(tr("statistics-range-collection")), value: undefined }
        : { label: tr("statistics-range-search"), value: custom };

  return (
    <div className="@container h-full overflow-y-auto">
      <ToolbarItems>
        <div className="flex min-w-0 items-center gap-2">
          <LateSpinner active={graphs.isFetching} />
          <Menu>
            <MenuTrigger asChild>
              <PopUpButton title={search || undefined} label={scopeLabel.label} value={scopeLabel.value} />
            </MenuTrigger>
            <MenuContent>
              <MenuLabel>{ts("scope")}</MenuLabel>
              <MenuCheckItem checked={scope === "deck"} onSelect={() => setScope("deck")} icon={<Layers />}>
                {deckName ?? ts("currentDeck")}
              </MenuCheckItem>
              <MenuCheckItem checked={scope === "collection"} onSelect={() => setScope("collection")} icon={<Library />}>
                {capitalize(tr("statistics-range-collection"))}
              </MenuCheckItem>
              <MenuCheckItem checked={scope === "custom"} onSelect={() => setSearching(true)} icon={<Search />}>
                {`${tr("statistics-range-search")}…`}
              </MenuCheckItem>
              {(decks ?? []).length > 0 && (
                <>
                  <MenuSeparator />
                  <SubMenu label={trLabel("qt-misc-choose-deck")} icon={<Layers />}>
                    <div className="max-h-[60vh] overflow-y-auto">
                      {(decks ?? []).map((d) => {
                        const parts = d.name.split("::");
                        return (
                          <MenuCheckItem
                            key={String(d.id)}
                            checked={scope === "deck" && d.id === selectedId}
                            onSelect={() => {
                              setChosenId(d.id);
                              setScope("deck");
                            }}
                          >
                            <span className="truncate" title={d.name} style={{ paddingInlineStart: (parts.length - 1) * 14 }}>
                              {parts[parts.length - 1]}
                            </span>
                          </MenuCheckItem>
                        );
                      })}
                    </div>
                  </SubMenu>
                </>
              )}
            </MenuContent>
          </Menu>
          <Segmented<GraphRange> label={ts("period")} size="sm" className={toolSegmented} value={range} onChange={setRange} options={periods} />
        </div>
      </ToolbarItems>

      {/* One column up to 960 px; two once the content area is 1280 px wide (REDESIGN-DESKTOP.md §7.5). */}
      <div className="mx-auto grid max-w-[960px] grid-cols-1 gap-4 px-6 pb-12 pt-5 @min-[1280px]:max-w-[1440px] @min-[1280px]:grid-cols-2">
        {body}
      </div>

      <PromptDialog
        open={searching}
        title={tr("statistics-range-search")}
        label={tr("statistics-range-search")}
        hint={ts("searchApply")}
        initial={scope === "custom" ? custom : (search ?? "")}
        confirm={tr("actions-search")}
        onClose={() => setSearching(false)}
        onSubmit={applySearch}
      />
    </div>
  );
}
