// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { create } from "zustand";

/** Whether the command palette is open: its chord also comes from the Card page, which only `WindowHost` hears. */
export const usePalette = create<{ open: boolean; toggle(): void; hide(): void }>((set) => ({
  open: false,
  toggle: () => set((s) => ({ open: !s.open })),
  hide: () => set({ open: false }),
}));
