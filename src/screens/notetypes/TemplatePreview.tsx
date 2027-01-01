// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** The live preview beside the Card Template editor. */
import { openUrl } from "@tauri-apps/plugin-opener";
import { AlertTriangle, Info } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { CardFrame, type CardFrameContent } from "@/components/CardFrame";
import { Spinner } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import type { AVTag } from "@/lib/anki/proto/anki/card_rendering_pb";
import type { Notetype } from "@/lib/anki/proto/anki/notetypes_pb";
import { errorMessage } from "@/lib/dom";
import { direction, firstLanguage, tr } from "@/lib/i18n";
import { cardFrameVars, usePrefs } from "@/lib/prefs";
import { tn } from "@/lib/strings/notetypes";
import { playTags, stopAudio } from "@/lib/study/audio";
import { useResolvedAppearance } from "@/lib/useAppearance";

import type { Loaded } from "./Editor";
import { addedFields, isCloze } from "./model";
import { bodyClass, flattenNodes, parsePreviewError, playButtons, templateForPreview, typeAnswerPreview, type PreviewError } from "./preview";

export type PreviewSide = "question" | "answer";

interface Rendered {
  html: string;
  css: string;
  bodyClass: string;
  av: AVTag[];
}

/** How long typing pauses before a template error strip appears, so half-written tags never flash. */
const RENDER_DELAY_MS = 200;
const ERROR_DELAY_MS = 600;

export function TemplatePreview({
  working,
  loaded,
  index,
  side,
  onSide,
  fillEmpty,
  night,
  clozeNumber,
}: {
  working: Notetype;
  loaded: Loaded;
  index: number;
  side: PreviewSide;
  onSide: (side: PreviewSide) => void;
  fillEmpty: boolean;
  night: boolean;
  clozeNumber: number;
}) {
  const theme = usePrefs((s) => s.theme);
  const resolved = useResolvedAppearance();
  const cloze = isCloze(working);
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [error, setError] = useState<PreviewError | null>(null);

  const template = working.templates[index];
  const css = working.config?.css ?? "";
  const cardOrd = cloze ? clozeNumber - 1 : index;
  // Only what the preview depends on, so unrelated edits do not re-render it.
  const templateKey = `${template?.config?.qFormat}\u0000${template?.config?.aFormat}\u0000${template?.ord?.val}\u0000${working.fields.map((f) => `${f.ord?.val}:${f.name}`).join("|")}`;

  useEffect(() => {
    let cancelled = false;
    let errorTimer: ReturnType<typeof setTimeout> | undefined;
    const started = performance.now();
    // Wait for typing to pause, as clayout does; errors wait a full 600ms without a key.
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const request = templateForPreview(loaded.original, working, index);
          const output = await core.renderUncommittedCard({
            note: loaded.note,
            cardOrd,
            template: request,
            fillEmpty,
            partialRender: false,
          });
          const text = flattenNodes(side === "question" ? output.questionNodes : output.answerNodes);
          const extracted = await core.extractAvTags({ text, questionSide: side === "question" });
          let html = extracted.text;
          if (html.includes("[[type:")) {
            const compared = side === "answer" ? (await core.compareAnswer({ expected: "example", provided: "sample", combining: true })).val : "";
            html = typeAnswerPreview(html, side, compared, tr("card-templates-type-boxes-warning"));
          }
          if (cancelled) return;
          setRendered({ html: playButtons(html, tr("actions-replay-audio")), css, bodyClass: bodyClass(cardOrd, night), av: extracted.avTags });
          setError(null);
        } catch (e) {
          if (cancelled) return;
          const parsed = parsePreviewError(errorMessage(e));
          const remaining = Math.max(0, ERROR_DELAY_MS - (performance.now() - started));
          errorTimer = setTimeout(() => {
            if (!cancelled) setError(parsed);
          }, remaining);
        }
      })();
    }, RENDER_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (errorTimer !== undefined) clearTimeout(errorTimer);
    };
    // `working` is read through templateKey and css to avoid needless renders.
  }, [templateKey, css, side, fillEmpty, night, cardOrd, index, loaded]);

  useEffect(() => () => stopAudio(), []);

  const frameAppearance = night ? (resolved === "light" ? "dark" : resolved) : "light";
  const content = useMemo<CardFrameContent | null>(
    () =>
      rendered && {
        html: rendered.html,
        css: rendered.css,
        bodyClass: rendered.bodyClass,
        side,
        frame: { dark: night, vars: cardFrameVars(theme, frameAppearance), dir: direction(), lang: firstLanguage() },
      },
    [rendered, side, night, theme, frameAppearance],
  );

  const added = addedFields(working);
  const notice = added.length ? tn("previewNewFields") : !loaded.realNote ? tn("previewExample") : null;

  return (
    <section aria-label={tr("card-templates-preview-box")} className="flex min-h-0 flex-col gap-2 px-6 py-4">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[12px] border border-line bg-canvas">
        <div className="relative min-h-0 flex-1">
          <CardFrame
            content={content}
            className="size-full border-0"
            title={tr("card-templates-preview-box")}
            onCommand={(cmd) => {
              if (cmd === "ans") onSide("answer");
              else if (cmd.startsWith("play:") && rendered) {
                const tag = rendered.av[Number(cmd.split(":")[2])];
                if (tag) void playTags([tag]);
              }
            }}
          />
          {!rendered && !error && (
            <div className="absolute inset-0 grid place-items-center">
              <Spinner className="size-5" />
            </div>
          )}
        </div>
        {error && (
          <div role="alert" className="flex shrink-0 items-start gap-2 border-t border-line bg-raised px-3 py-2 text-caption">
            <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-danger" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-ink">{error.headline || tn("previewFailed")}</p>
              {(error.detail || error.link) && (
                <div className="flex items-baseline gap-2 text-ink-2">
                  {error.detail && (
                    <span className="selectable min-w-0 flex-1 truncate" title={error.detail}>
                      {error.detail}
                    </span>
                  )}
                  {error.link && (
                    <button
                      type="button"
                      onClick={() => void openUrl(error.link!.href)}
                      className="shrink-0 rounded-[5px] font-medium text-accent-ink hover:underline"
                    >
                      {error.link.label}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      {notice && (
        <p className="flex items-start gap-1.5 text-caption text-ink-3">
          <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          {notice}
        </p>
      )}
    </section>
  );
}
