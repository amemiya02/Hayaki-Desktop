// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The Add window's toolbar (DESIGN.md › Layout): a 52 px band that
 * moves the window, and the Note Type and Deck pop-ups in it. The band leaves
 * room for the macOS traffic lights.
 */
import { Command } from "cmdk";
import { Search } from "lucide-react";
import { Popover } from "radix-ui";
import type { ReactNode } from "react";

import type { ChooserItem } from "@/components/editor/Chooser";
import { PopUpButton } from "@/components/toolbar";
import { cn, menuRowClass, menuSeparatorClass, MenuTick, PopoverContent, Tooltip } from "@/components/ui";
import { ariaChord } from "@/lib/chord";
import { te } from "@/lib/strings/editor";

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

function ItemName({ name, hierarchical }: { name: string; hierarchical?: boolean }) {
  if (!hierarchical || !name.includes("::")) return <span className="truncate">{name}</span>;
  const parts = name.split("::");
  const leaf = parts.pop();
  return (
    <span className="truncate">
      <span className="text-ink-3">{parts.join(" :: ")} :: </span>
      {leaf}
    </span>
  );
}

export interface ChooserAction {
  id: string;
  label: string;
  icon?: ReactNode;
  run: () => void;
}

/**
 * Anki's Note Type and Deck choosers as toolbar pop-up buttons: the button
 * names the choice, and opens a searchable list. `actions` follow the list
 * (Image Occlusion, Manage Note Types) and stay visible while searching.
 */
export function ToolbarChooser({
  label,
  keys,
  items,
  value,
  onSelect,
  open,
  onOpenChange,
  searchLabel,
  hierarchical,
  actions,
  className,
}: {
  label: string;
  keys?: string;
  items: ChooserItem[];
  value: bigint | null;
  onSelect: (id: bigint) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  searchLabel: string;
  hierarchical?: boolean;
  actions?: ChooserAction[];
  className?: string;
}) {
  const current = items.find((item) => item.id === value);
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Tooltip content={label} keys={keys}>
        <Popover.Trigger asChild>
          <PopUpButton
            label={label}
            value={current ? <ItemName name={current.name} hierarchical={hierarchical} /> : "—"}
            aria-keyshortcuts={ariaChord(keys)}
            aria-label={current ? `${label}: ${current.name}` : label}
            className={cn("shrink", className)}
          />
        </Popover.Trigger>
      </Tooltip>
      <PopoverContent
        align="start"
        sideOffset={8}
        onCloseAutoFocus={(e) => {
          // The other list took this one's place: taking the focus back would close it as well.
          if (document.querySelector("[role=dialog][data-state=open]")) e.preventDefault();
        }}
        className="w-[340px] overflow-hidden"
      >
        <Command loop label={searchLabel} className="flex max-h-[min(440px,64vh)] flex-col">
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search aria-hidden className="size-4 shrink-0 text-ink-3" />
            <Command.Input
              autoFocus
              placeholder={searchLabel}
              className="h-10 w-full bg-transparent text-control text-ink outline-none placeholder:text-ink-3"
            />
          </div>
          <Command.List className="min-h-0 overflow-auto p-1 [--menu-lead:32px]">
            <Command.Empty className="px-3 py-6 text-center text-control text-ink-3">{te("noMatches")}</Command.Empty>
            {items.map((item) => (
              <Command.Item
                key={String(item.id)}
                value={`${item.name}\u0001${item.id}`}
                keywords={[item.name]}
                onSelect={() => {
                  onSelect(item.id);
                  onOpenChange(false);
                }}
                className={cn(menuRowClass, "data-[selected=true]:bg-highlight")}
              >
                {item.id === value && <MenuTick />}
                <ItemName name={item.name} hierarchical={hierarchical} />
              </Command.Item>
            ))}
            {actions && actions.length > 0 && (
              <>
                <Command.Separator alwaysRender className={menuSeparatorClass} />
                {actions.map((action) => (
                  <Command.Item
                    key={action.id}
                    forceMount
                    value={`\u0002${action.id}`}
                    onSelect={() => {
                      onOpenChange(false);
                      action.run();
                    }}
                    className={cn(menuRowClass, "data-[selected=true]:bg-highlight")}
                  >
                    {action.icon}
                    <span className="truncate">{action.label}</span>
                  </Command.Item>
                ))}
              </>
            )}
          </Command.List>
        </Command>
      </PopoverContent>
    </Popover.Root>
  );
}
