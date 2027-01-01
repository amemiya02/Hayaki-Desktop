// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Grade Now (`Browser.grade_now`): answer the selected Cards with one of the four buttons. */
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Keys } from "@/components/keys";
import { Button, cn, Dialog, Spinner } from "@/components/ui";
import * as core from "@/lib/anki/generated/core";
import { CardAnswer_Rating } from "@/lib/anki/proto/anki/scheduler_pb";
import { dialogCovered } from "@/lib/dom";
import { tr } from "@/lib/i18n";
import { tb } from "@/lib/strings/browse";

import { errorText } from "./dialogs";

const GRADES = [
  { rating: CardAnswer_Rating.AGAIN, label: "studying-again", key: "1", color: "text-again" },
  { rating: CardAnswer_Rating.HARD, label: "studying-hard", key: "2", color: "text-hard" },
  { rating: CardAnswer_Rating.GOOD, label: "studying-good", key: "3", color: "text-good" },
  { rating: CardAnswer_Rating.EASY, label: "studying-easy", key: "4", color: "text-easy" },
] as const;

export function GradeNowDialog({ cardIds, onClose }: { cardIds: bigint[]; onClose: () => void }) {
  const [busy, setBusy] = useState<CardAnswer_Rating | null>(null);

  const grade = async (rating: CardAnswer_Rating) => {
    if (busy !== null) return;
    setBusy(rating);
    try {
      await core.gradeNow({ cardIds, rating });
      onClose();
    } catch (error) {
      toast.error(errorText(error));
      setBusy(null);
    }
  };

  // Anki answers with 1 to 4 here, as in the reviewer.
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || dialogCovered()) return;
      const hit = GRADES.find((g) => g.key === e.key);
      if (!hit) return;
      e.preventDefault();
      void grade(hit.rating);
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  });

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={tr("actions-grade-now")}
      description={tb(cardIds.length === 1 ? "gradeNowLeadOne" : "gradeNowLead", { count: cardIds.length })}
      width={460}
      footer={<Button onClick={onClose}>{tr("actions-cancel")}</Button>}
    >
      <div className="grid grid-cols-4 gap-2 py-1">
        {GRADES.map((g) => (
          <Button key={g.key} disabled={busy !== null} onClick={() => void grade(g.rating)} title={tr("actions-shortcut-key", { val: g.key })} className="h-14 flex-col gap-1">
            {busy === g.rating ? <Spinner /> : <span className={cn("text-body font-semibold", g.color)}>{tr(g.label)}</span>}
            <Keys keys={g.key} />
          </Button>
        ))}
      </div>
    </Dialog>
  );
}
