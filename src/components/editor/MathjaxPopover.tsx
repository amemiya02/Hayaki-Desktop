// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The small editor that opens on a MathJax chip, like Anki's MathjaxOverlay:
 * Inline / Block / Chemistry mode switch, a 3-to-6-line monospace source field,
 * a typeset preview, and a Trash / Done footer. Edits go straight to the chip,
 * so the field already holds them when the popover closes.
 */
import { Trash2 } from "lucide-react";
import { Popover } from "radix-ui";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { CardFrame, type CardFrameContent } from "@/components/CardFrame";
import { Button, cn, fieldClass, IconButton, PopoverContent, Segmented } from "@/components/ui";
import { displayChord } from "@/lib/chord";
import { isComposing } from "@/lib/dom";
import { direction, firstLanguage, tr } from "@/lib/i18n";
import { cardFrameVars, usePrefs } from "@/lib/prefs";
import { te } from "@/lib/strings/editor";
import { useResolvedAppearance } from "@/lib/useAppearance";

import { mathSource, mathStored } from "./mathjax";

export type MathTab = "inline" | "block" | "chemistry";

const CHEMISTRY = /^\s*\\ce\{([\s\S]*)\}\s*$/;

/** Removes the redundant "MathJax" prefix from Anki's labels for compact tabs; the full label stays in `title`. */
export function shortMathLabel(full: string): string {
  const stripped = full
    .replace(/\bMathJax\b[\s-]*/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!stripped) return full;
  return /^[a-z]/.test(stripped) ? stripped[0].toUpperCase() + stripped.slice(1) : stripped;
}

export function mathTabOf(source: string, block: boolean): MathTab {
  if (block) return "block";
  if (CHEMISTRY.test(source)) return "chemistry";
  return "inline";
}

export function switchMathTab(source: string, from: MathTab, to: MathTab): { source: string; block: boolean } {
  if (to === from) return { source, block: to === "block" };
  if (to === "chemistry") {
    return { source: CHEMISTRY.test(source) ? source : `\\ce{${source}}`, block: false };
  }
  const unwrapped = from === "chemistry" ? (CHEMISTRY.exec(source)?.[1] ?? source) : source;
  return { source: unwrapped, block: to === "block" };
}

/** Keeps focus on Segmented when switched via keyboard arrows; returns focus to source on pointer click. */
export function shouldReturnFocusToSource(active: Element | null): boolean {
  if (active?.closest?.('[role="radiogroup"]') && active.matches?.(":focus-visible")) return false;
  return true;
}

/** 3 to 6 lines of 12px mono text (1.45 line-height) + 16px vertical padding + 2px border. */
const SOURCE_MIN_H = 70;
const SOURCE_MAX_H = 122;

export interface MathjaxPopoverProps {
  chip: HTMLElement;
  /** Called after the chip changes, so the field saves it. */
  onChange: () => void;
  onRemove: () => void;
  onClose: () => void;
}

export function MathjaxPopover({ chip, onChange, onRemove, onClose }: MathjaxPopoverProps) {
  const initialSource = mathSource(chip.dataset.mathjax ?? "");
  const initialBlock = chip.dataset.block === "true";
  const [source, setSource] = useState(initialSource);
  const [block, setBlock] = useState(initialBlock);
  const [tab, setTab] = useState<MathTab>(() => mathTabOf(initialSource, initialBlock));
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const theme = usePrefs((s) => s.theme);
  const resolved = useResolvedAppearance();
  const night = resolved !== "light";

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(SOURCE_MAX_H, Math.max(SOURCE_MIN_H, el.scrollHeight))}px`;
  }, [source]);

  const update = (nextSource: string, nextBlock: boolean, nextTab: MathTab = mathTabOf(nextSource, nextBlock)) => {
    setSource(nextSource);
    setBlock(nextBlock);
    setTab(nextTab);
    chip.dataset.mathjax = mathStored(nextSource);
    chip.dataset.block = String(nextBlock);
    chip.textContent = nextSource;
    onChange();
  };

  const onTabChange = (nextTab: MathTab) => {
    const next = switchMathTab(source, tab, nextTab);
    const focusSource = shouldReturnFocusToSource(document.activeElement);
    update(next.source, next.block, nextTab);
    if (!focusSource) return;
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      const caret = nextTab === "chemistry" && CHEMISTRY.test(el.value) ? el.value.length - 1 : el.value.length;
      el.setSelectionRange(caret, caret);
    });
  };

  const content = useMemo<CardFrameContent | null>(() => {
    if (!source.trim()) return null;
    const baseVars = cardFrameVars(theme, resolved);
    const danger = typeof document !== "undefined" ? getComputedStyle(document.documentElement).getPropertyValue("--danger").trim() : "";
    return {
      html: block ? `\\[${mathStored(source)}\\]` : `\\(${mathStored(source)}\\)`,
      css:
        "html, body { margin: 0; background: transparent !important; min-height: 100%; display: grid; place-items: center; }" +
        "body { padding: 8px 12px; font-size: 20px; text-align: center; box-sizing: border-box; }" +
        "mjx-merror, .mjx-error { color: var(--danger) !important; background: transparent !important; font-size: 12px !important; font-family: var(--font-ui, sans-serif) !important; }",
      bodyClass: ["card", night ? "nightMode night_mode" : ""].filter(Boolean).join(" "),
      side: "question",
      frame: {
        dark: night,
        vars: { ...baseVars, "--canvas": "transparent", "--bg": "transparent", ...(danger && { "--danger": danger }) },
        dir: direction(),
        lang: firstLanguage(),
      },
    };
  }, [source, block, night, theme, resolved]);

  const inlineFull = tr("editing-mathjax-inline");
  const blockFull = tr("editing-mathjax-block");
  const chemFull = tr("editing-mathjax-chemistry");

  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={{ current: chip }} />
      <PopoverContent
        align="start"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          const input = inputRef.current;
          input?.focus();
          if (input) {
            // A new chemistry formula puts the caret inside \ce{ }.
            const caret = CHEMISTRY.test(input.value) ? input.value.length - 1 : input.value.length;
            input.setSelectionRange(caret, caret);
          }
        }}
        onCloseAutoFocus={(e) => e.preventDefault()}
        aria-label={te("mathSource")}
        className="w-[360px] max-w-[calc(100vw-16px)] p-3"
      >
        <Segmented<MathTab>
          label={te("mathSource")}
          size="sm"
          stretch
          value={tab}
          onChange={onTabChange}
          options={[
            { value: "inline", label: shortMathLabel(inlineFull), title: inlineFull },
            { value: "block", label: shortMathLabel(blockFull), title: blockFull },
            { value: "chemistry", label: shortMathLabel(chemFull), title: chemFull },
          ]}
        />
        <textarea
          ref={inputRef}
          value={source}
          aria-label={te("mathSource")}
          placeholder={tr("editing-mathjax-placeholder", { accept: displayChord("Enter"), newline: displayChord("Shift+Enter") })}
          spellCheck={false}
          rows={3}
          dir="ltr"
          onChange={(e) => update(e.target.value, block)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !isComposing(e.nativeEvent)) {
              e.preventDefault();
              onClose();
            }
          }}
          className={cn(fieldClass, "mt-2.5 block h-auto min-h-[70px] max-h-[122px] resize-none overflow-y-auto py-2 font-mono text-caption leading-[1.45]")}
        />
        <div
          aria-label={tr("editing-mathjax-preview")}
          className="mt-2.5 grid h-[92px] place-items-center overflow-auto rounded-[8px] border border-line bg-surface-2"
        >
          {content ? (
            <CardFrame content={content} title={tr("editing-mathjax-preview")} className="size-full border-0 bg-transparent" />
          ) : (
            <p className="px-4 text-center text-caption text-ink-3">{te("mathEmpty")}</p>
          )}
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <IconButton size="sm" label={te("mathRemove")} onClick={onRemove}>
            <Trash2 />
          </IconButton>
          <Button size="sm" variant="primary" onClick={onClose}>
            {te("mathDone")}
          </Button>
        </div>
      </PopoverContent>
    </Popover.Root>
  );
}
