// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Ctrl+K, and in Browse Ctrl+Shift+K: every destination, Deck and tool, reachable by typing. */
import { Command } from "cmdk";
import {
  Archive,
  BarChart3,
  Database,
  Download,
  Eraser,
  FileCog,
  FolderOpen,
  Filter,
  Image,
  ImagePlus,
  Keyboard,
  BookOpen,
  Maximize,
  Redo2,
  ZoomIn,
  ZoomOut,
  Layers,
  PanelLeft,
  Moon,
  Palette,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  SlidersHorizontal,
  SquareChevronRight,
  Undo2,
  Upload,
  Users,
} from "lucide-react";
import { Dialog as RadixDialog } from "radix-ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { focusOwner, returnFocus } from "@/components/dialog-focus";
import { Layer } from "@/components/exit-ghost";
import { Keys } from "@/components/keys";
import { PathText } from "@/components/path-text";
import { cn, dialogSurface, Scrim } from "@/components/ui";
import { errorMessage } from "@/lib/dom";
import { firstLanguage, t, tr, trLabel } from "@/lib/i18n";
import { importPackage } from "@/lib/import";
import { useNav } from "@/lib/nav";
import { usePrefs } from "@/lib/prefs";
import { useApp } from "@/lib/session-store";
import { ts } from "@/lib/strings/shell";
import { useSession } from "@/lib/study/session";
import { openFilteredDeck } from "@/screens/filtered";
import { startImageOcclusion } from "@/screens/image-occlusion/start";
import { useBrowseCurrent } from "@/screens/browse/store";
import { useCurrentDeck, useDeckTree } from "@/lib/queries";
import { themeNames, themeOrder, type ThemeId } from "@/lib/themes";
import type { DeckTreeNode } from "@/lib/anki/proto/anki/decks_pb";

import { openManual } from "./help";
import { studyHasCard } from "./menubar";
import { DECK_OPTIONS, PANE_LABELS, rank, search, SETTINGS, usePalette, type Findable, type Group } from "./palette";
import { useScrollFade } from "./scroll-fade";
import { openStudyDeck } from "./StudyDeck";
import { pressChord } from "./synthetic-keys";
import { redoLabel, runRedo, runUndo, undoLabel, useUndoStatus } from "./undo";
import { toggleFullscreen } from "./WindowHost";
import { openSettingsWindow } from "./window-bridge";
import { zoom } from "./zoom";
import { useExport } from "./ExportDialog";
import { chordsOn, GLOBAL_KEYS, screenCommands } from "./shortcuts";
import { useShortcutsSheet } from "./ShortcutsSheet";
import { checkDatabase, checkMedia, createBackup, emptyCards } from "./Tools";
import { openBackup } from "./Backups";
import { useSync } from "@/lib/sync";
import { invokeCommand, usePlugins } from "@/lib/plugins/host";
import { tp } from "@/lib/strings/plugins";

function flatten(node: DeckTreeNode | undefined, out: DeckTreeNode[] = []): DeckTreeNode[] {
  for (const child of node?.children ?? []) {
    out.push(child);
    flatten(child, out);
  }
  return out;
}

/** Each keystroke draws the rows again, which is felt with thousands of Decks. */
const MOST_DECKS = 50;

interface Entry extends Findable {
  id: string;
  icon: ReactNode;
  keys?: readonly string[];
  /** Where it leads, for a setting. */
  place?: string;
  /** Custom display for nested Deck names (`PathText`). */
  render?: () => ReactNode;
  run?: () => unknown;
  /** Types this into the palette instead of running something. */
  types?: string;
}

function Item({ entry, onSelect }: { entry: Entry; onSelect: () => void }) {
  return (
    <Command.Item
      value={entry.id}
      onSelect={onSelect}
      className="flex h-9 cursor-default items-center gap-3 rounded-[8px] px-2.5 text-body text-ink data-[selected=true]:bg-highlight [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-ink-2"
    >
      {entry.icon}
      {entry.render ? <span className="min-w-0 flex-1">{entry.render()}</span> : <span className="min-w-0 flex-1 truncate">{entry.label()}</span>}
      {entry.place && <span className="shrink-0 text-caption text-ink-3">{entry.place}</span>}
      {entry.keys && entry.keys.length > 0 && <Keys keys={entry.keys} />}
    </Command.Item>
  );
}

export function CommandPalette({ onSync }: { onSync: () => void }) {
  const { open, hide } = usePalette();
  // Another collection starts with it closed.
  useEffect(() => hide, [hide]);

  if (!open) return null;
  return <CommandPaletteDialog onSync={onSync} onClose={hide} />;
}

function CommandPaletteDialog({ onSync, onClose }: { onSync: () => void; onClose: () => void }) {
  const go = useNav((s) => s.go);
  const { data: tree } = useDeckTree();
  const setAppearance = usePrefs((s) => s.setAppearance);
  const setTheme = usePrefs((s) => s.setTheme);
  const showExport = useExport((s) => s.show);
  const { data: undoStatus } = useUndoStatus(true);
  const pluginCommands = usePlugins((s) => s.commands);

  // Read while rendering: the input has the focus before any effect runs.
  const [before] = useState(focusOwner);
  const chosen = useRef<(() => unknown) | null>(null);
  const choose = (entry: Entry) => {
    if (entry.types) return setQuery(entry.types);
    chosen.current = entry.run ?? null;
    onClose();
  };
  /** The command runs with the palette gone and the focus back, as if it had been chosen on the page. */
  const closed = async (event: Event) => {
    event.preventDefault();
    returnFocus(before);
    try {
      await chosen.current?.();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const [query, setQuery] = useState("");
  const route = useNav((s) => s.route);
  const browseCard = useBrowseCurrent((s) => s.cardId);
  const phase = useSession((s) => s.phase);

  const lang = firstLanguage().toLowerCase();
  const themeLabel = (id: ThemeId) => (lang.startsWith("zh") ? themeNames[id].zh : lang.startsWith("ja") ? themeNames[id].ja : themeNames[id].en);
  const themeWords = [t("settings.theme"), "theme"];
  const on = (chords: readonly string[]) => chordsOn(route.name, chords);
  const deckName = (name: string) => name.replaceAll("::", " :: ");
  const decks = flatten(tree);
  const { data: current } = useCurrentDeck();
  const deck = decks.find((d) => d.deckId === current?.id);
  const openDeckOptions = (d: DeckTreeNode) => (d.filtered ? openFilteredDeck({ deckId: d.deckId }) : go({ name: "deck-options", deckId: d.deckId }));

  const groups: Group<Entry>[] = [
    {
      id: "current",
      heading: tr("browsing-current-deck"),
      entries: deck
        ? [
            // Once something is typed it is found among the Decks. In Study it is on already.
            ...(route.name === "study" ? [] : [{ id: "study-current", icon: <Play />, label: () => ts("studyDeck", { deck: deckName(deck.name) }), keys: on(GLOBAL_KEYS.study), only: "browsing" as const, run: () => go({ name: "study", deckId: deck.deckId }) }]),
            { id: "deck-options", icon: <SlidersHorizontal />, label: () => `${tr("deck-config-title")}: ${deckName(deck.name)}`, run: () => openDeckOptions(deck) },
          ]
        : [],
    },
    {
      id: "go",
      heading: t("palette.go"),
      entries: [
        { id: "decks", icon: <Layers />, label: () => t("nav.decks"), keys: on(GLOBAL_KEYS.decks), run: () => go({ name: "decks" }) },
        { id: "add", icon: <Plus />, label: () => tr("actions-add"), keys: on(GLOBAL_KEYS.add), run: () => go({ name: "add" }) },
        { id: "browse", icon: <Search />, label: () => t("nav.browse"), keys: on(GLOBAL_KEYS.browse), run: () => go({ name: "browse" }) },
        { id: "stats", icon: <BarChart3 />, label: () => t("nav.stats"), keys: on(GLOBAL_KEYS.stats), run: () => go({ name: "stats" }) },
        { id: "settings", icon: <Settings />, label: () => t("nav.settings"), keys: on(GLOBAL_KEYS.preferences), run: () => go({ name: "settings" }) },
        { id: "notetypes", icon: <FileCog />, label: () => tr("qt-misc-manage-note-types"), keys: on(GLOBAL_KEYS.notetypes), run: () => go({ name: "notetypes" }) },
      ],
    },
    {
      id: "screen",
      heading: route.name === "study" ? ts("cardMenu") : t("nav.browse"),
      entries: screenCommands(route.name, route.name === "browse" ? browseCard !== null : studyHasCard(route.name, phase)).map(({ label, keys }) => ({
        id: `screen:${keys[0]}`,
        icon: <SquareChevronRight />,
        label,
        keys,
        run: () => pressChord(keys[0]),
      })),
    },
    {
      id: "actions",
      heading: t("palette.actions"),
      entries: [
        { id: "sync", icon: <RefreshCw />, label: () => tr("qt-misc-sync"), keys: on(GLOBAL_KEYS.sync), run: onSync },
        { id: "import", icon: <Download />, label: () => t("decks.import"), keys: on(GLOBAL_KEYS.import), run: () => importPackage() },
        { id: "export", icon: <Upload />, label: () => trLabel("exporting-export"), keys: on(GLOBAL_KEYS.export), run: () => showExport() },
        // Named after the step, as Anki's Edit menu is; each shows only when it can run.
        ...(!undoStatus || undoStatus.undo !== "" ? [{ id: "undo", icon: <Undo2 />, label: () => undoLabel(undoStatus), keys: on(GLOBAL_KEYS.undo), run: runUndo }] : []),
        ...(undoStatus && undoStatus.redo !== "" ? [{ id: "redo", icon: <Redo2 />, label: () => redoLabel(undoStatus), keys: on(GLOBAL_KEYS.redo), run: runRedo }] : []),
        { id: "study-deck", icon: <Play />, label: () => trLabel("qt-misc-study-deck"), keys: on(GLOBAL_KEYS.studyDeck), run: openStudyDeck },
        // Browse has its own, which starts from the search.
        ...(route.name !== "browse"
          ? [{ id: "filtered", icon: <Filter />, label: () => trLabel("qt-misc-create-filtered-deck"), keys: route.name === "decks" ? GLOBAL_KEYS.createFiltered : undefined, run: () => openFilteredDeck() }]
          : []),
        { id: "image-occlusion", icon: <ImagePlus />, label: () => tr("notetypes-image-occlusion-name"), run: () => startImageOcclusion() },
        { id: "switch-profile", icon: <Users />, label: () => trLabel("qt-accel-switch-profile"), keys: on(GLOBAL_KEYS.switchProfile), run: () => useApp.getState().switchProfile() },
        { id: "sidebar", icon: <PanelLeft />, label: () => (usePrefs.getState().sidebarCollapsed ? ts("showSidebar") : ts("hideSidebar")), keys: on(GLOBAL_KEYS.sidebar), run: () => usePrefs.getState().toggleSidebar() },
        { id: "shortcuts", icon: <Keyboard />, label: () => ts("shortcuts"), keys: on(GLOBAL_KEYS.shortcuts), run: () => useShortcutsSheet.getState().show() },
        { id: "manual", icon: <BookOpen />, label: () => `${trLabel("qt-accel-guide")}: ${ts("manual")}`, run: openManual },
        { id: "fullscreen", icon: <Maximize />, label: () => trLabel("qt-accel-full-screen"), keys: on(GLOBAL_KEYS.fullscreen), run: toggleFullscreen },
        { id: "zoom-in", icon: <ZoomIn />, label: () => trLabel("qt-accel-zoom-in"), keys: on(GLOBAL_KEYS.zoomIn), run: () => zoom("in") },
        { id: "zoom-out", icon: <ZoomOut />, label: () => trLabel("qt-accel-zoom-out"), keys: on(GLOBAL_KEYS.zoomOut), run: () => zoom("out") },
        { id: "zoom-reset", icon: <ZoomIn />, label: () => trLabel("qt-accel-reset-zoom"), keys: on(GLOBAL_KEYS.zoomReset), run: () => zoom("reset") },
      ],
    },
    {
      id: "study",
      heading: tr("decks-study"),
      most: MOST_DECKS,
      entries: decks.map((d) => ({
        id: `study:${d.deckId}`,
        icon: <Play />,
        label: () => deckName(d.name),
        render: () => <PathText name={d.name} />,
        names: [d.name],
        keywords: [tr("decks-study"), "study"],
        only: d === deck ? "searching" : undefined,
        run: () => go({ name: "study", deckId: d.deckId }),
      })),
    },
    {
      id: "plugins",
      heading: tp("title"),
      entries: pluginCommands.map((c) => ({
        id: `plugin:${c.pluginId}:${c.id}`,
        icon: <Puzzle />,
        label: () => `${c.pluginName}: ${c.title}`,
        keys: c.shortcut ? [c.shortcut] : undefined,
        run: () => invokeCommand(c),
      })),
    },
    {
      id: "tools",
      heading: t("palette.tools"),
      entries: [
        { id: "check-database", icon: <Database />, label: () => tr("database-check-title"), run: checkDatabase },
        { id: "check-media", icon: <Image />, label: () => tr("media-check-window-title"), run: checkMedia },
        { id: "empty-cards", icon: <Eraser />, label: () => tr("empty-cards-window-title"), run: emptyCards },
        { id: "create-backup", icon: <Archive />, label: () => t("tools.createBackup"), run: createBackup },
        { id: "load-backup", icon: <FolderOpen />, label: () => trLabel("qt-accel-load-backup"), run: openBackup },
        { id: "media-log", icon: <ScrollText />, label: () => tr("sync-media-log-title"), run: () => useSync.getState().showLog(true) },
        { id: "manage-plugins", icon: <Puzzle />, label: () => tp("manage"), run: () => go({ name: "plugins" }) },
      ],
    },
    {
      id: "appearance",
      heading: t("settings.appearance"),
      entries: [
        ...(["system", "light", "dark", "black"] as const).map((a) => ({
          id: `appearance:${a}`,
          icon: <Moon />,
          label: () => `${t("settings.appearance")}: ${t(`settings.${a}`)}`,
          run: () => setAppearance(a),
        })),
        // One entry for the ten Themes, which a Theme's name or the word itself brings out.
        ...(rank(query, [""], themeWords) === 2 ? [] : [{ id: "change-theme", icon: <Palette />, label: () => t("palette.changeTheme"), types: `${t("settings.theme")} ` }]),
        ...themeOrder.map((id) => ({
          id: `theme:${id}`,
          icon: <Palette />,
          label: () => `${t("settings.theme")}: ${themeLabel(id)}`,
          names: Object.values(themeNames[id]),
          keywords: themeWords,
          only: "searching" as const,
          run: () => setTheme(id),
        })),
      ],
    },
    {
      id: "settings",
      heading: t("nav.settings"),
      entries: [
        ...SETTINGS.map(({ pane, label, section }, i) => ({
          id: `setting:${i}`,
          icon: <Settings />,
          label,
          keywords: section && [section()],
          place: PANE_LABELS[pane]() === label() ? undefined : PANE_LABELS[pane](),
          run: () => openSettingsWindow(pane),
        })),
        ...(deck && !deck.filtered
          ? DECK_OPTIONS.map((label, i) => ({ id: `option:${i}`, icon: <SlidersHorizontal />, label, place: tr("deck-config-title"), only: "searching" as const, run: () => openDeckOptions(deck) }))
          : []),
      ],
    },
  ];
  const results = search(groups, query);
  const listRef = useRef<HTMLDivElement>(null);
  const fadeStyle = useScrollFade(listRef, `${query}:${results.length}`);

  return (
    <RadixDialog.Root open onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <Scrim />
        <RadixDialog.Content
          asChild
          aria-label={t("palette.title")}
          onCloseAutoFocus={(event) => void closed(event)}
          className={cn(dialogSurface, "top-[14vh] w-[600px] translate-y-0 overflow-hidden")}
        >
          <Layer>
            <RadixDialog.Title className="sr-only">{t("palette.title")}</RadixDialog.Title>
            <RadixDialog.Description className="sr-only">{t("palette.placeholder")}</RadixDialog.Description>
            {/* A click leaves the focus in the field, which cmdk's list and frame would take: an entry may only type into it. */}
            <Command loop shouldFilter={false} label={t("palette.title")} onMouseDown={(e) => !(e.target instanceof HTMLInputElement) && e.preventDefault()}>
              <div className="flex items-center gap-3 border-b border-line px-4">
                <Search className="size-4 shrink-0 text-ink-3" />
                <Command.Input
                  autoFocus
                  value={query}
                  onValueChange={setQuery}
                  placeholder={t("palette.placeholder")}
                  className="h-12 flex-1 bg-transparent text-title font-normal text-ink outline-none placeholder:text-ink-3 focus-visible:outline-none"
                />
                <Keys keys="Esc" />
              </div>
              <Command.List ref={listRef} style={fadeStyle} className="max-h-[min(56vh,436px)] overflow-y-auto scroll-py-2 p-1.5">
                {results.length === 0 && (
                  <div role="presentation" className="flex h-[72px] items-center justify-center px-3 text-center text-control text-ink-3">
                    {t("palette.empty")}
                  </div>
                )}
                {results.map(({ id, heading, entries, cut }) => (
                  <Command.Group
                    key={id}
                    heading={heading}
                    className="[&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:h-7 [&_[cmdk-group-heading]]:items-center [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:text-micro [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-ink-3"
                  >
                    {entries.map((entry) => (
                      <Item key={entry.id} entry={entry} onSelect={() => choose(entry)} />
                    ))}
                    {cut && (
                      <div role="presentation" className="px-2.5 py-2 text-caption text-ink-3">
                        {t("palette.moreDecks", { count: MOST_DECKS })}
                      </div>
                    )}
                  </Command.Group>
                ))}
              </Command.List>
            </Command>
          </Layer>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
