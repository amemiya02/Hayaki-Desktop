import "./styles/app.css";

import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { useNav } from "./lib/nav";
import { queryClient } from "./lib/queries";
import { windowKind } from "./shell/window-bridge";

// Development builds expose navigation to the visual test driver (scripts/preview.mjs, attached to the running app).
if (import.meta.env.DEV) (window as unknown as { __hayakiNav: typeof useNav }).__hayakiNav = useNav;

/**
 * One bundle serves every window: the main window, Settings and Add. A
 * document knows which it is from the `window` parameter its opener set.
 */
async function start(): Promise<void> {
  const kind = windowKind();
  const root = createRoot(document.getElementById("root")!);
  const { App } = kind === "main" ? await import("./App") : await import("./shell/SecondaryWindow");
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
}

void start();
