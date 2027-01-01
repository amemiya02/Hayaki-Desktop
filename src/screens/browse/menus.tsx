// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Right-click menus: the menus of `ui.tsx` on Radix ContextMenu instead of DropdownMenu. */
import { ContextMenu } from "radix-ui";
import type { ReactNode } from "react";

import { Layer } from "@/components/exit-ghost";
import {
  cn,
  keepFocusTaken,
  type MenuCheckItemProps,
  MenuChevron,
  menuItemClass,
  menuLabelClass,
  menuSeparatorClass,
  MenuShortcut,
  menuSurface,
  MenuTick,
  SUBMENU_OFFSET,
} from "@/components/ui";

export const CtxRoot = ContextMenu.Root;
export const CtxTrigger = ContextMenu.Trigger;

export function CtxContent({ children }: { children: ReactNode }) {
  return (
    <ContextMenu.Portal>
      <ContextMenu.Content asChild className={menuSurface} collisionPadding={8} onCloseAutoFocus={keepFocusTaken}>
        <Layer>{children}</Layer>
      </ContextMenu.Content>
    </ContextMenu.Portal>
  );
}

export function CtxItem({
  children,
  shortcut,
  onSelect,
  danger,
  disabled,
}: {
  children: ReactNode;
  shortcut?: string;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <ContextMenu.Item onSelect={onSelect} disabled={disabled} className={cn(menuItemClass, danger && "text-danger [&_svg]:text-danger")}>
      {children}
      {shortcut && <MenuShortcut>{shortcut}</MenuShortcut>}
    </ContextMenu.Item>
  );
}

export function CtxCheck({ children, checked, onSelect, shortcut, icon, keepOpen }: MenuCheckItemProps) {
  return (
    <ContextMenu.CheckboxItem
      checked={checked}
      onSelect={(e) => {
        if (keepOpen) e.preventDefault();
        onSelect();
      }}
      className={menuItemClass}
    >
      {checked && <MenuTick />}
      {icon}
      {children}
      {shortcut && <MenuShortcut>{shortcut}</MenuShortcut>}
    </ContextMenu.CheckboxItem>
  );
}

export function CtxSeparator() {
  return <ContextMenu.Separator className={menuSeparatorClass} />;
}

export function CtxLabel({ children }: { children: ReactNode }) {
  return <ContextMenu.Label className={menuLabelClass}>{children}</ContextMenu.Label>;
}

export function CtxSub({ label, icon, children }: { label: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <ContextMenu.Sub>
      <ContextMenu.SubTrigger className={cn(menuItemClass, "data-[state=open]:bg-highlight")}>
        {icon}
        {label}
        <MenuChevron />
      </ContextMenu.SubTrigger>
      <ContextMenu.Portal>
        <ContextMenu.SubContent asChild sideOffset={4} alignOffset={SUBMENU_OFFSET} collisionPadding={8} className={menuSurface}>
          <Layer>{children}</Layer>
        </ContextMenu.SubContent>
      </ContextMenu.Portal>
    </ContextMenu.Sub>
  );
}
