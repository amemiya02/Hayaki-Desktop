// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, GraduationCap, Undo2 } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import { t, tr } from "@/lib/i18n";
import { useCurrentDeck, useStudiedToday } from "@/lib/queries";
import { useSession } from "@/lib/study/session";
import { hasBuried, useUnbury } from "@/screens/decks/unbury";
import { openCustomStudy } from "@/screens/filtered";

/** The finished screen: says why there is nothing left and when to come back. */
export function Finished({ onBack, error }: { onBack: () => void; error: string | null }) {
  const { data: info } = useQuery({ queryKey: ["congrats", "session"], queryFn: () => core.congratsInfo(), staleTime: 0 });
  const { data: studied } = useStudiedToday();
  const { data: deck } = useCurrentDeck();

  const unbury = useUnbury(deck?.id, info, () => useSession.getState().reload());

  // C opens Custom Study for the Deck just finished, as on Anki's overview.
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.key !== "c" || e.ctrlKey || e.metaKey || e.altKey || !deck || document.querySelector("[role=dialog]")) return;
      e.preventDefault();
      openCustomStudy(deck.id);
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [deck]);

  const lines: string[] = [];
  if (info) {
    if (info.learnRemaining > 0) {
      lines.push(tr("scheduling-learn-remaining", { remaining: info.learnRemaining }));
    }
    if (info.reviewRemaining) lines.push(tr("scheduling-today-review-limit-reached"));
    if (info.newRemaining) lines.push(tr("scheduling-today-new-limit-reached"));
    if (hasBuried(info)) lines.push(tr("scheduling-buried-cards-found", { unburyThem: tr("scheduling-unbury-them") }));
  }

  const answered = useSession((s) => s.answered);

  return (
    <div className="grid h-full place-items-center bg-canvas px-8">
      <div className="flex w-full max-w-[480px] flex-col items-center rounded-[16px] border border-line bg-surface px-8 py-9 text-center shadow-card animate-rise-in">
        <span className="mb-5 grid size-16 place-items-center rounded-full bg-accent-soft text-accent-ink ring-8 ring-accent-softer">
          <Check className="size-8" strokeWidth={2.25} />
        </span>
        <h1 className="text-headline font-semibold text-ink text-balance">
          {error ? t("error.title") : tr("scheduling-congratulations-finished")}
        </h1>
        {error && <p className="selectable mt-3 text-control text-danger">{error}</p>}
        {lines.map((line) => (
          <p key={line} className="mt-2.5 text-body leading-relaxed text-ink-2 text-pretty">
            {line}
          </p>
        ))}
        {(answered > 0 || studied) && (
          <div className="mt-5 flex w-full flex-col items-center gap-1 rounded-[10px] bg-surface-2 px-4 py-3">
            {answered > 0 && (
              <p className="tabular text-title font-semibold text-ink">
                {answered.toLocaleString()}
              </p>
            )}
            {studied && <p className="text-caption text-ink-2">{studied}</p>}
          </div>
        )}
        <div className="mt-7 flex flex-wrap justify-center gap-2">
          {hasBuried(info) && (
            <Button size="lg" onClick={unbury.request}>
              <Undo2 />
              {tr("studying-unbury")}
            </Button>
          )}
          {deck && (
            <Button size="lg" onClick={() => openCustomStudy(deck.id)} title={`${tr("actions-custom-study")} (C)`}>
              <GraduationCap />
              {tr("actions-custom-study")}
            </Button>
          )}
          <Button variant="primary" size="lg" onClick={onBack} autoFocus>
            <ArrowLeft />
            {t("study.back")}
          </Button>
        </div>
      </div>
      {unbury.dialog}
    </div>
  );
}
