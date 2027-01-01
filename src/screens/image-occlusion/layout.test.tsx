// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TooltipProvider } from "@/components/ui";

import { MaskEditor } from "./MaskEditor";

describe("Image Occlusion layout (B-10)", () => {
  it("places captions in a 28px status line below the canvas, never over the image", () => {
    const html = renderToString(
      <TooltipProvider>
        <MaskEditor
          imageUrl="test.png"
          size={{ width: 600, height: 400 }}
          value={[]}
          onChange={() => {}}
          canUndo={false}
          canRedo={false}
          onUndo={() => {}}
          onRedo={() => {}}
          active
        />
      </TooltipProvider>,
    );
    expect(html).toContain('id="io-editor-hint"');
    expect(html).toContain("h-7 shrink-0 items-center justify-between");
    expect(html).not.toContain("pointer-events-none absolute inset-x-0 bottom-0");
    // Rail buttons: 16px icons in 32px r8 buttons, pressed accent-soft.
    expect(html).toContain("size-8 shrink-0 place-items-center rounded-[8px]");
    expect(html).toContain("[&amp;_svg]:size-4");
    expect(html).toContain("bg-accent-soft");
  });

  it("uses a 220px colour popover with 24px swatches in 36px targets and EmptyState for start screen", () => {
    const maskSource = readFileSync(resolve(import.meta.dirname, "MaskEditor.tsx"), "utf8");
    expect(maskSource).toContain('sideOffset={8}');
    expect(maskSource).toContain('w-[220px] p-3');
    expect(maskSource).toContain("size-9");
    expect(maskSource).toContain("size-6 rounded-full");
    expect(maskSource).not.toContain("w-[206px]");
    expect(maskSource).not.toContain("size-[42px]");

    const indexSource = readFileSync(resolve(import.meta.dirname, "index.tsx"), "utf8");
    expect(indexSource).toContain("<EmptyState");
    expect(indexSource).not.toContain("border-dashed");
  });
});
