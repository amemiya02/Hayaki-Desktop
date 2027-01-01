// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The window's source list (DESIGN.md › Navigation): the three areas, then
 * searches, Tags, Note Types and plugin panels. It holds places, not Decks:
 * the Deck outline lives once, in the Decks area. Every row below the areas
 * opens Browse with its search. Nothing critical sits at the bottom.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BarChart3, Bookmark, ChevronRight, Clock, Flag, Layers, PauseCircle, PlusCircle, Search, Shapes, Tag } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { confirm } from "@/components/confirm";
import { cn, PromptDialog } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import { errorMessage } from "@/lib/dom";
import { t, tr, localizedNumber } from "@/lib/i18n";
import { useNav, type Route } from "@/lib/nav";
import { totals, useDeckTree } from "@/lib/queries";
import { runnable, usePlugins } from "@/lib/plugins/host";
import { tp } from "@/lib/strings/plugins";
import { ts } from "@/lib/strings/shell";
import { deleteSavedSearch, renameSavedSearch, useSavedSearches } from "@/screens/browse/saved-searches";
import { panelIcon } from "@/screens/plugins/meta";

import { popupMenu } from "./native-menu";
import { FIXED_SEARCHES, rowShown, searchTerm } from "./sidebar-model";

const GROUPS_KEY = "hayaki.sidebar.open";

function readGroups(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(GROUPS_KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

function useOpenGroups() {
  const [open, setOpen] = useState<Record<string, boolean>>(readGroups);
  const toggle = (id: string, fallback: boolean) => {
    // Read what is stored now: every group keeps its own state in the one entry.
    const stored = readGroups();
    const next = { ...stored, [id]: !(open[id] ?? fallback) };
    try {
      localStorage.setItem(GROUPS_KEY, JSON.stringify(next));
    } catch {
      // Without storage the groups open as before next time.
    }
    setOpen((current) => ({ ...current, [id]: next[id] }));
  };
  return { isOpen: (id: string, fallback: boolean) => open[id] ?? fallback, toggle };
}

function Row({
  icon,
  label,
  count,
  selected,
  onSelect,
  onContextMenu,
  hint,
}: {
  icon: ReactNode;
  label: string;
  count?: string;
  selected: boolean;
  onSelect: () => void;
  onContextMenu?: () => void;
  hint?: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      onContextMenu={
        onContextMenu &&
        ((e) => {
          e.preventDefault();
          onContextMenu();
        })
      }
      aria-current={selected ? "page" : undefined}
      title={hint}
      className={cn(
        "flex h-7 w-full shrink-0 items-center gap-2 rounded-[7px] px-2 text-start text-control text-ink outline-none",
        "focus-visible:shadow-ring-inset [&>svg]:size-4 [&>svg]:shrink-0",
        selected
          ? "bg-sidebar-selected font-medium inactive:bg-sidebar-selected-idle [&>svg]:text-ink"
          : "font-normal transition-colors duration-[var(--dur-fast)] ease-standard hover:bg-sidebar-hover active:bg-sidebar-press active:duration-0 [&>svg]:text-ink-2 hover:[&>svg]:text-ink active:[&>svg]:text-ink",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count && <span className={cn("tabular shrink-0 text-caption", selected ? "text-ink-2" : "text-ink-3")}>{count}</span>}
    </button>
  );
}

function Group({ id, label, defaultOpen, children, empty }: { id: string; label: string; defaultOpen: boolean; children: ReactNode; empty?: boolean }) {
  const { isOpen, toggle } = useOpenGroups();
  const open = isOpen(id, defaultOpen);
  if (empty) return null;
  return (
    <div className="mt-4 flex flex-col gap-px">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => toggle(id, defaultOpen)}
        className="group flex h-6 items-center gap-1 rounded-[6px] px-2 text-start text-micro font-semibold text-ink-3 outline-none focus-visible:shadow-ring-inset"
      >
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronRight
          aria-hidden
          // A closed group shows its chevron, or it reads as an empty one.
          className={cn(
            "size-3.5 shrink-0 transition-transform duration-[var(--dur-fast)] ease-standard rtl:rotate-180",
            open && "rotate-90 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 rtl:rotate-90",
          )}
        />
      </button>
      {open && children}
    </div>
  );
}

function useTags() {
  return useQuery({
    queryKey: ["sidebar", "tags"],
    queryFn: async () => {
      const tree = await core.tagTree();
      return tree.children.map((child) => child.name);
    },
  });
}

function useNotetypes() {
  return useQuery({
    queryKey: ["sidebar", "notetypes"],
    queryFn: async () => (await core.getNotetypeNames()).entries.map((entry) => entry.name),
  });
}

/** Panels of running plugins, as pages of their own (ADR 0004). */
function PluginPanels({ route }: { route: Route }) {
  const go = useNav((s) => s.go);
  const installed = usePlugins((s) => s.installed);
  const paused = usePlugins((s) => s.paused);
  const panels = runnable(installed, paused).flatMap((p) =>
    p.manifest!.permissions.includes("ui") ? p.manifest!.panels.map((panel) => ({ pluginId: p.id, panel })) : [],
  );
  return (
    <Group id="plugins" label={tp("title")} defaultOpen empty={panels.length === 0}>
      {panels.map(({ pluginId, panel }) => {
        const Icon = panelIcon(panel.icon);
        return (
          <Row
            key={`${pluginId}:${panel.id}`}
            icon={<Icon />}
            label={panel.title}
            selected={route.name === "plugin" && route.pluginId === pluginId && route.panelId === panel.id}
            onSelect={() => go({ name: "plugin", pluginId, panelId: panel.id })}
          />
        );
      })}
    </Group>
  );
}

const normalize = async (value: string) => (await core.buildSearchString({ filter: { case: "parsableText", value } })).val;

/** The row Browse shows now. Nothing is asked of the core while Browse is closed or shows no search. */
function useRowShown(shown: string, saved: string[], ours: string[]): string | null {
  const { data } = useQuery({
    queryKey: ["sidebar", "shown", shown, saved, ours],
    queryFn: () => rowShown(shown, saved, ours, normalize),
    enabled: shown !== "",
    staleTime: Infinity,
    // Browse rewrites the search it was given: the row stays marked meanwhile.
    placeholderData: keepPreviousData,
  });
  if (shown === "") return null;
  return ours.includes(shown) || saved.includes(shown) ? shown : (data ?? null);
}

type Prompt = { kind: "rename-tag"; tag: string } | { kind: "rename-search"; name: string };

export function Sidebar() {
  const route = useNav((s) => s.route);
  const go = useNav((s) => s.go);
  const { data: tree } = useDeckTree();
  const { data: saved } = useSavedSearches();
  const { data: tags } = useTags();
  const { data: notetypes } = useNotetypes();
  const [prompt, setPrompt] = useState<Prompt | null>(null);

  const due = totals(tree).total;
  const search = route.name === "browse" ? (route.search ?? "") : null;
  const browse = (value: string) => go({ name: "browse", search: value });
  const row = useRowShown(
    search?.trim() ?? "",
    (saved ?? []).map((item) => item.search),
    [
      ...Object.values(FIXED_SEARCHES),
      ...(tags ?? []).map((tag) => searchTerm("tag", tag)),
      ...(notetypes ?? []).map((name) => searchTerm("note", name)),
    ],
  );
  const isSearch = (value: string) => row === value;

  const fail = (error: unknown) => toast.error(errorMessage(error));

  const tagMenu = (tag: string) =>
    void popupMenu([
      { label: t("nav.browse"), run: () => browse(searchTerm("tag", tag)) },
      "-",
      { label: ts("rename"), run: () => setPrompt({ kind: "rename-tag", tag }) },
      {
        label: `${ts("deleteTag")}…`,
        run: () =>
          void confirm({ title: ts("deleteTag"), message: ts("deleteTagMessage", { tag }), confirm: tr("actions-delete"), danger: true })
            .then((ok) => (ok ? core.removeTags({ val: tag }) : undefined))
            .catch(fail),
      },
    ]);

  const searchMenu = (name: string, value: string) =>
    void popupMenu([
      { label: t("nav.browse"), run: () => browse(value) },
      "-",
      { label: ts("rename"), run: () => setPrompt({ kind: "rename-search", name }) },
      {
        label: `${ts("deleteSearch")}…`,
        run: () =>
          void confirm({ title: ts("deleteSearch"), message: name, confirm: tr("actions-delete"), danger: true })
            .then((ok) => (ok ? deleteSavedSearch(name) : undefined))
            .catch(fail),
      },
    ]);

  return (
    <nav aria-label="Hayaki" className="flex h-full flex-col bg-sidebar-surface">
      {/* The traffic lights and the window's drag area. */}
      <div data-tauri-drag-region className="h-[52px] shrink-0" />
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
        <div className="flex flex-col gap-px">
          <Row
            icon={<Layers />}
            label={t("nav.decks")}
            hint={`${t("nav.decks")} (D)`}
            count={due > 0 ? localizedNumber(due) : undefined}
            selected={route.name === "decks" || route.name === "deck"}
            onSelect={() => go({ name: "decks" })}
          />
          <Row
            icon={<Search />}
            label={t("nav.browse")}
            hint={`${t("nav.browse")} (B)`}
            selected={route.name === "browse" && row === null}
            onSelect={() => go({ name: "browse" })}
          />
          <Row
            icon={<BarChart3 />}
            label={t("nav.stats")}
            hint={`${t("nav.stats")} (T)`}
            selected={route.name === "stats"}
            onSelect={() => go({ name: "stats" })}
          />
        </div>

        <Group id="searches" label={ts("searches")} defaultOpen>
          <Row icon={<Clock />} label={ts("dueToday")} selected={isSearch(FIXED_SEARCHES.dueToday)} onSelect={() => browse(FIXED_SEARCHES.dueToday)} />
          <Row icon={<PlusCircle />} label={ts("addedToday")} selected={isSearch(FIXED_SEARCHES.addedToday)} onSelect={() => browse(FIXED_SEARCHES.addedToday)} />
          <Row icon={<Flag />} label={ts("flagged")} selected={isSearch(FIXED_SEARCHES.flagged)} onSelect={() => browse(FIXED_SEARCHES.flagged)} />
          <Row icon={<PauseCircle />} label={tr("browsing-suspended")} selected={isSearch(FIXED_SEARCHES.suspended)} onSelect={() => browse(FIXED_SEARCHES.suspended)} />
          {(saved ?? []).map((item) => (
            <Row
              key={item.name}
              icon={<Bookmark />}
              label={item.name}
              hint={item.search}
              selected={isSearch(item.search)}
              onSelect={() => browse(item.search)}
              onContextMenu={() => searchMenu(item.name, item.search)}
            />
          ))}
        </Group>

        <Group id="tags" label={tr("browsing-sidebar-tags")} defaultOpen={false} empty={(tags ?? []).length === 0}>
          {(tags ?? []).map((tag) => (
            <Row
              key={tag}
              icon={<Tag />}
              label={tag}
              selected={isSearch(searchTerm("tag", tag))}
              onSelect={() => browse(searchTerm("tag", tag))}
              onContextMenu={() => tagMenu(tag)}
            />
          ))}
        </Group>

        <Group id="notetypes" label={tr("browsing-sidebar-notetypes")} defaultOpen={false} empty={(notetypes ?? []).length === 0}>
          {(notetypes ?? []).map((name) => (
            <Row
              key={name}
              icon={<Shapes />}
              label={name}
              selected={isSearch(searchTerm("note", name))}
              onSelect={() => browse(searchTerm("note", name))}
            />
          ))}
        </Group>

        <PluginPanels route={route} />
      </div>

      <PromptDialog
        open={prompt !== null}
        title={prompt?.kind === "rename-tag" ? ts("renameTag") : ts("renameSearch")}
        label={prompt?.kind === "rename-tag" ? tr("browsing-sidebar-tags") : tr("browsing-sidebar-saved-searches")}
        initial={prompt?.kind === "rename-tag" ? prompt.tag : (prompt?.name ?? "")}
        confirm={tr("actions-rename")}
        onClose={() => setPrompt(null)}
        onSubmit={async (next) => {
          if (prompt?.kind === "rename-tag") await core.renameTags({ currentPrefix: prompt.tag, newPrefix: next });
          else if (prompt?.kind === "rename-search") await renameSavedSearch(prompt.name, next);
        }}
      />
    </nav>
  );
}
