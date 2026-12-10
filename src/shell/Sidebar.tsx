// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { BarChart3, ChevronRight, ChevronsUpDown, Filter, ImageMinus, ImagePlus, Layers, MoreHorizontal, RefreshCw, Search, Settings, Users } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Avatar, chooseAvatar } from "@/components/Avatar";
import { cn, IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, motionTokens } from "@/components/ui";
import { withChord } from "@/lib/chord";
import * as core from "@/lib/anki/generated/core";
import type { DeckTreeNode } from "@/lib/anki/proto/anki/decks_pb";
import { SetDeckCollapsedRequest_Scope } from "@/lib/anki/proto/anki/decks_pb";
import { t, tr, trLabel } from "@/lib/i18n";
import { useNav, type Route } from "@/lib/nav";
import { getDeckTree, leafName, useDeckTree } from "@/lib/queries";
import { useApp } from "@/lib/session-store";
import { td } from "@/lib/strings/decks";
import { deckDragHandlers, useDeckDrag, useDropTarget } from "@/screens/decks/drag";
import { CtxContent, CtxItem, CtxRoot, CtxSeparator, CtxTrigger } from "@/screens/browse/menus";
import { DeckMenuItems, removeDeck, useDeckDialogs } from "@/screens/decks/actions";
import { runnable, usePlugins } from "@/lib/plugins/host";
import { tp } from "@/lib/strings/plugins";
import { panelIcon } from "@/screens/plugins/meta";
import { TOP_LEVEL } from "@/screens/decks/model";

function NavItem({
  icon,
  label,
  active,
  onClick,
  shortcut,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
  shortcut?: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      title={shortcut ? `${label} (${shortcut})` : undefined}
      className={cn(
        "group relative flex h-[32px] w-full items-center gap-2.5 rounded-[8px] px-2.5 text-start text-control font-medium",
        "transition-colors duration-[var(--dur-fast)] [&>svg]:relative [&>svg]:z-10 [&>svg]:size-4 [&>svg]:shrink-0",
        active ? "text-accent-ink" : "text-ink hover:bg-sidebar-hover [&>svg]:text-ink-2",
      )}
    >
      {active && (
        <motion.span
          layoutId="sidebar-nav-active"
          transition={{ type: "spring", stiffness: 580, damping: 42, mass: 0.7 }}
          className="pointer-events-none absolute inset-0 rounded-[8px] bg-accent-soft"
        />
      )}
      {icon}
      <span className="relative z-10 min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

function GroupLabel({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pb-1 pt-4 text-caption font-semibold text-ink-2">{children}</div>;
}

/** A Deck tree's children open and close by height; reduced motion makes it instant. */
export function Expand({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  const m = motionTokens();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="children"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ height: { duration: m.base, ease: m.easeOut }, opacity: { duration: m.quick, ease: m.easeOut } }}
          className={cn("overflow-hidden", className)}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Shown while a Deck is dragged, so it can be dropped back at the top level. */
function TopLevelDrop() {
  const dragging = useDeckDrag((s) => s.source !== null);
  const drop = useDropTarget(TOP_LEVEL);
  if (!dragging) return null;
  return (
    <div
      data-deck-drop="0"
      className={cn(
        "mb-1 grid h-[30px] place-items-center rounded-[7px] border border-dashed border-line-strong text-caption text-ink-3",
        drop.valid && "border-transparent bg-accent-soft text-accent-ink shadow-ring-inset",
      )}
    >
      {td("topLevel")}
    </div>
  );
}

function DeckBranch({ node, depth, route }: { node: DeckTreeNode; depth: number; route: Route }) {
  const go = useNav((s) => s.go);
  const onMove = useDeckDialogs((s) => s.move);
  const [menuOpen, setMenuOpen] = useState(false);
  const drop = useDropTarget(node.deckId);
  const due = node.newCount + node.learnCount + node.reviewCount;
  const active = route.name === "deck" && route.deckId === node.deckId;
  const hasChildren = node.children.length > 0;

  const toggle = () =>
    void core.setDeckCollapsed(
      { deckId: node.deckId, collapsed: !node.collapsed, scope: SetDeckCollapsedRequest_Scope.REVIEWER },
      { origin: "sidebar" },
    );

  return (
    <li>
      <CtxRoot>
        <CtxTrigger asChild>
          <div
            data-deck-drop={String(node.deckId)}
            {...deckDragHandlers(node, getDeckTree)}
            className={cn(
              "group flex h-[30px] items-center rounded-[7px] pe-2 text-control transition-colors duration-[var(--dur-fast)]",
              active ? "bg-accent-soft text-accent-ink" : "text-ink hover:bg-sidebar-hover",
              drop.isSource && "opacity-45",
              drop.valid && "bg-accent-soft shadow-ring-inset",
              drop.over && !drop.valid && "cursor-not-allowed",
            )}
            style={{ paddingInlineStart: 4 + depth * 14 }}
          >
            {hasChildren ? (
              <button
                data-no-drag
                aria-label={node.collapsed ? "Expand" : "Collapse"}
                aria-expanded={!node.collapsed}
                onClick={toggle}
                className="grid size-5 shrink-0 place-items-center rounded-[5px] text-ink-3 hover:text-ink"
              >
                <ChevronRight
                  className={cn("size-3.5 transition-transform duration-[var(--dur)] ease-out rtl:rotate-180", !node.collapsed && "rotate-90 rtl:rotate-90")}
                />
              </button>
            ) : (
              <span className="size-5 shrink-0" />
            )}
            <button
              onClick={() => go({ name: "deck", deckId: node.deckId })}
              onKeyDown={(e) => {
                if (e.key.toLowerCase() === "m" && !e.ctrlKey && !e.metaKey && !e.altKey) onMove(node);
                if (e.key === "Delete") void removeDeck(node, "sidebar");
              }}
              className="flex h-full min-w-0 flex-1 items-center gap-2 ps-1 text-start"
              title={node.name}
            >
              <span className={cn("min-w-0 flex-1 truncate", depth === 0 && "font-medium", node.filtered && "text-accent-ink")}>
                {leafName(node.name)}
              </span>
              {due > 0 && (
                <span className={cn("tabular text-caption group-hover:hidden group-focus-within:hidden", menuOpen && "hidden", active ? "text-accent-ink" : "text-ink-2")}>{due}</span>
              )}
            </button>
            <Menu onOpenChange={setMenuOpen}>
              <MenuTrigger asChild>
                <IconButton
                  data-no-drag
                  label={t("study.more")}
                  size="sm"
                  className="-me-1 hidden size-6 group-hover:inline-flex group-focus-within:inline-flex data-[state=open]:inline-flex"
                >
                  <MoreHorizontal />
                </IconButton>
              </MenuTrigger>
              <MenuContent align="start">
                <DeckMenuItems node={node} origin="sidebar" Item={MenuItem} Separator={MenuSeparator} study />
              </MenuContent>
            </Menu>
          </div>
        </CtxTrigger>
        <CtxContent>
          <DeckMenuItems node={node} origin="sidebar" Item={CtxItem} Separator={CtxSeparator} study />
        </CtxContent>
      </CtxRoot>
      {hasChildren && (
        <Expand open={!node.collapsed}>
          <ul>
            {node.children.map((child) => (
              <DeckBranch key={String(child.deckId)} node={child} depth={depth + 1} route={route} />
            ))}
          </ul>
        </Expand>
      )}
    </li>
  );
}

/** Panels of running plugins, as pages of their own (ADR 0004). */
function PluginPanels({ route }: { route: Route }) {
  const go = useNav((s) => s.go);
  const installed = usePlugins((s) => s.installed);
  const paused = usePlugins((s) => s.paused);
  const panels = runnable(installed, paused).flatMap((p) =>
    p.manifest!.permissions.includes("ui") ? p.manifest!.panels.map((panel) => ({ pluginId: p.id, panel })) : [],
  );
  if (panels.length === 0) return null;
  return (
    <>
      <GroupLabel>{tp("title")}</GroupLabel>
      {panels.map(({ pluginId, panel }) => {
        const Icon = panelIcon(panel.icon);
        return (
          <NavItem
            key={`${pluginId}:${panel.id}`}
            icon={<Icon />}
            label={panel.title}
            active={route.name === "plugin" && route.pluginId === pluginId && route.panelId === panel.id}
            onClick={() => go({ name: "plugin", pluginId, panelId: panel.id })}
          />
        );
      })}
    </>
  );
}

export function Sidebar({ onSync, syncing }: { onSync: () => void; syncing: boolean }) {
  const route = useNav((s) => s.route);
  const go = useNav((s) => s.go);
  const { data: tree } = useDeckTree();
  const profile = useApp((s) => s.profile);
  const switchProfile = useApp((s) => s.switchProfile);
  const decks = tree?.children ?? [];
  const regular = decks.filter((d) => !d.filtered);
  const filtered = decks.filter((d) => d.filtered);
  const name = profile?.name ?? "";
  const avatar = useApp((s) => s.profiles.find((p) => p.id === s.profile?.id)?.avatar);
  const setAvatar = useApp((s) => s.setAvatar);

  const changeAvatar = async () => {
    if (!profile) return;
    try {
      const picked = await chooseAvatar();
      if (picked) await setAvatar(profile.id, picked);
    } catch (error) {
      toast.error(t("profile.avatarFailed"), { description: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <nav aria-label="Hayaki" className="flex h-full flex-col bg-sidebar-surface">
      <div className="flex h-[52px] shrink-0 items-center gap-2.5 px-4">
        <img src="/hayaki-mark.svg" alt="" className="size-5 shrink-0" />
        <span className="text-title font-semibold tracking-[-0.015em] text-ink">Hayaki</span>
      </div>
      <div data-drag-scroll className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3 pt-1">
        <NavItem icon={<Layers />} label={t("nav.decks")} shortcut="D" active={route.name === "decks"} onClick={() => go({ name: "decks" })} />
        <NavItem icon={<Search />} label={t("nav.browse")} shortcut="B" active={route.name === "browse"} onClick={() => go({ name: "browse" })} />
        <NavItem icon={<BarChart3 />} label={t("nav.stats")} shortcut="T" active={route.name === "stats"} onClick={() => go({ name: "stats" })} />
        {/* Above the Deck tree, which can run to hundreds of rows. */}
        <PluginPanels route={route} />

        {regular.length > 0 && (
          <>
            <GroupLabel>{t("nav.decks")}</GroupLabel>
            <TopLevelDrop />
            <ul>
              {regular.map((node) => (
                <DeckBranch key={String(node.deckId)} node={node} depth={0} route={route} />
              ))}
            </ul>
          </>
        )}
        {filtered.length > 0 && (
          <>
            <GroupLabel>
              <span className="inline-flex items-center gap-1.5">
                <Filter className="size-3" />
                {t("nav.filtered")}
              </span>
            </GroupLabel>
            <ul>
              {filtered.map((node) => (
                <DeckBranch key={String(node.deckId)} node={node} depth={0} route={route} />
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="flex items-center gap-1 border-t border-line px-2.5 py-2">
        <Menu>
          <MenuTrigger asChild>
            <button
              className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[7px] px-1.5 text-start transition-colors duration-[var(--dur-fast)] hover:bg-sidebar-hover data-[state=open]:bg-sidebar-hover"
              aria-label={`${tr("profiles-profiles")}: ${name}`}
            >
              <Avatar name={name} src={avatar} className="size-6 text-micro" />
              <span className="min-w-0 flex-1 truncate text-control font-medium text-ink">{name}</span>
              <ChevronsUpDown className="size-3.5 shrink-0 text-ink-3" />
            </button>
          </MenuTrigger>
          <MenuContent align="start" side="top">
            <MenuItem shortcut="Ctrl+Shift+P" onSelect={() => void switchProfile()}>
              <Users />
              {trLabel("qt-accel-switch-profile")}
            </MenuItem>
            <MenuItem onSelect={() => void changeAvatar()}>
              <ImagePlus />
              {t("profile.setAvatar")}
            </MenuItem>
            {avatar && profile && (
              <MenuItem onSelect={() => void setAvatar(profile.id, null).catch((error) => toast.error(String(error)))}>
                <ImageMinus />
                {t("profile.removeAvatar")}
              </MenuItem>
            )}
            <MenuSeparator />
            <MenuItem shortcut="Ctrl+P" onSelect={() => go({ name: "settings" })}>
              <Settings />
              {t("nav.settings")}
            </MenuItem>
          </MenuContent>
        </Menu>
        <IconButton label={withChord(t("nav.sync"), "Y")} size="sm" onClick={onSync} disabled={syncing}>
          <RefreshCw className={cn(syncing && "animate-spin")} />
        </IconButton>
        <IconButton
          label={withChord(t("nav.settings"), "Ctrl+P")}
          size="sm"
          onClick={() => go({ name: "settings" })}
          className={cn(route.name === "settings" && "bg-accent-soft text-accent-ink")}
        >
          <Settings />
        </IconButton>
      </div>
    </nav>
  );
}
