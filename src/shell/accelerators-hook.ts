// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { useEffect } from "react";

import { isMacPlatform } from "@/lib/chord";

import { isWebViewAccelerator } from "./accelerators";

/** Key events whose default only this filter cancelled. */
const filtered = new WeakSet<Event>();

/**
 * Whether something on the page already used this key (Radix closing a menu,
 * a field, another handler), as opposed to the web view's accelerators being
 * cancelled below. Key handlers test this rather than `defaultPrevented`.
 */
export function handledByPage(e: Event): boolean {
  return e.defaultPrevented && !filtered.has(e);
}

/** Stops the web view's own browser shortcuts (reload, print, …) in every window. */
export function useWebViewAccelerators(): void {
  useEffect(() => {
    const dev = import.meta.env.DEV;
    const mac = isMacPlatform();
    const listener = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && isWebViewAccelerator(e, dev, mac)) {
        e.preventDefault();
        filtered.add(e);
      }
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);
}
