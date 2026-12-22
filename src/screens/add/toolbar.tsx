// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The Add window's toolbar (REDESIGN-DESKTOP.md §6.1, §7.7): a 52 px band that
 * moves the window, with 28 px ghost buttons and the Note Type and Deck
 * pop-ups. The band leaves room for the macOS traffic lights.
 */
import { Command } from "cmdk";
import { Check, ChevronDown, Search } from "lucide-react";
import { Popover } from "radix-ui";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

import type { ChooserItem } from "@/components/editor/Chooser";
import { cn, Tooltip } from "@/components/ui";
import { withChord } from "@/lib/chord";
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

export const toolbarButtonClass =
  "inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-1.5 rounded-[8px] px-1.5 text-control text-ink-2 select-none " +
  "transition-colors duration-[80ms] hover:bg-selected-idle hover:text-ink " +
  "aria-pressed:bg-selected aria-pressed:text-ink data-[state=open]:bg-selected data-[state=open]:text-ink " +
  "disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0";

/** A ghost toolbar button; its label is its tooltip and accessible name. */
export const ToolbarButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { label: string; chord?: string; showLabel?: boolean }
>(function ToolbarButton({ label, chord, showLabel, className, children, type = "button", ...props }, ref) {
  return (
    <Tooltip content={withChord(label, chord)}>
      <button ref={ref} type={type} aria-label={label} className={cn(toolbarButtonClass, showLabel && "px-2", className)} {...props}>
        {children}
        {showLabel && <span>{label}</span>}
      </button>
    </Tooltip>
  );
});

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
  chord,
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
  chord?: string;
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
      <Tooltip content={withChord(label, chord)}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={current ? `${label}: ${current.name}` : label}
            className={cn(toolbarButtonClass, "min-w-0 shrink justify-start px-2", className)}
          >
            <span className="shrink-0 text-ink-3">{label}</span>
            <span className="min-w-0 truncate font-medium text-ink">
              {current ? <ItemName name={current.name} hierarchical={hierarchical} /> : "—"}
            </span>
            <ChevronDown aria-hidden className="!size-3.5 text-ink-3" />
          </button>
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          onCloseAutoFocus={(e) => {
            // The other list took this one's place: taking the focus back would close it as well.
            if (document.querySelector("[role=dialog][data-state=open]")) e.preventDefault();
          }}
          className="z-50 w-[340px] overflow-hidden rounded-[12px] border border-line bg-raised shadow-pop"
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
            <Command.List className="min-h-0 overflow-auto p-1">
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
                  className="flex h-8 items-center gap-2 rounded-[6px] px-2.5 text-control text-ink outline-none data-[selected=true]:bg-selected"
                >
                  <ItemName name={item.name} hierarchical={hierarchical} />
                  {item.id === value && <Check aria-hidden className="ms-auto size-4 shrink-0 text-ink-2" />}
                </Command.Item>
              ))}
              {actions && actions.length > 0 && (
                <>
                  <Command.Separator alwaysRender className="mx-1.5 my-1 h-px bg-line" />
                  {actions.map((action) => (
                    <Command.Item
                      key={action.id}
                      forceMount
                      value={`\u0002${action.id}`}
                      onSelect={() => {
                        onOpenChange(false);
                        action.run();
                      }}
                      className="flex h-8 items-center gap-2 rounded-[6px] px-2.5 text-control text-ink-2 outline-none data-[selected=true]:bg-selected data-[selected=true]:text-ink [&_svg]:size-4 [&_svg]:shrink-0"
                    >
                      {action.icon}
                      <span className="truncate">{action.label}</span>
                    </Command.Item>
                  ))}
                </>
              )}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
