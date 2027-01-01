// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { useEffect } from "react";

import { isMacPlatform } from "@/lib/chord";
import { passOn } from "@/lib/handled-keys";

import { isWebViewAccelerator } from "./accelerators";

/** Stops the web view's own browser shortcuts (reload, print, …) in every window. */
export function useWebViewAccelerators(): void {
  useEffect(() => {
    const dev = import.meta.env.DEV;
    const mac = isMacPlatform();
    const listener = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && isWebViewAccelerator(e, dev, mac)) {
        e.preventDefault();
        passOn(e);
      }
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);
}
