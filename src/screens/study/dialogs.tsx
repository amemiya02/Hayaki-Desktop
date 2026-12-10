// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The reviewer's dialogs: Set Due Date and Reset Card (delegated to the shared
 * browser dialogs with reviewer defaults), the timebox notice, and Edit Current.
 */
import { NoteEditor } from "@/components/editor/NoteEditor";
import { Button, Dialog } from "@/components/ui";
import { tr } from "@/lib/i18n";
import type { TimeboxReached } from "@/lib/study/review-flow";
import { ForgetDialog as SharedForgetDialog, SetDueDialog as SharedSetDueDialog } from "@/screens/browse/dialogs";

export function SetDueDialog({ onClose, onSubmit }: { onClose: () => void; onSubmit: (days: string) => Promise<void> }) {
  return <SharedSetDueDialog count={1} context="reviewer" onClose={onClose} onSubmit={onSubmit} />;
}

export function ForgetDialog({ onClose, onSubmit }: { onClose: () => void; onSubmit: (restorePosition: boolean, resetCounts: boolean) => Promise<void> }) {
  return <SharedForgetDialog context="reviewer" onClose={onClose} onSubmit={onSubmit} />;
}

/** Anki's timebox message box: Continue starts a new timebox, Finish leaves study. */
export function TimeboxDialog({ notice, onContinue, onFinish }: { notice: TimeboxReached; onContinue: () => void; onFinish: () => void }) {
  // Anki passes the minutes as text, and collapses the message's line breaks.
  const message = tr("studying-card-studied-in-minute", { cards: notice.cards, minutes: String(notice.minutes) })
    .replace(/\s+/g, " ")
    .trim();
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onContinue()}
      title={message}
      footer={
        <>
          <Button onClick={onFinish}>{tr("studying-finish")}</Button>
          <Button variant="primary" autoFocus onClick={onContinue}>
            {tr("studying-continue")}
          </Button>
        </>
      }
    />
  );
}

/** Edit Current: the Note's fields in place; closing returns to the same Card. */
export function EditCurrentDialog({ noteId, onClose }: { noteId: bigint; onClose: () => void }) {
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tr("editing-edit-current")}
      width={760}
      footer={
        <Button variant="primary" onClick={onClose}>
          {tr("actions-close")}
        </Button>
      }
    >
      <div className="-mx-5 h-[min(62vh,620px)] border-y border-line">
        <NoteEditor noteId={noteId} autoFocus />
      </div>
    </Dialog>
  );
}
