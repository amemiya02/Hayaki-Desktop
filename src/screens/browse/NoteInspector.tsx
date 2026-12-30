// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Browse's inspector: the editor of the selected row's Note. While the next
 * Note loads the last one stays in view, locked, as its row is no longer the
 * one selected.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { NoteEditor } from "@/components/editor/NoteEditor";
import { LateSpinner } from "@/components/ui";

import { NoteReader, type Shown } from "./inspector";

interface Props {
  /** The one row selected, if there is just one. */
  row: bigint | null;
  /** Its Note: undefined until it is known, null when there is none to edit. */
  noteId: bigint | null | undefined;
  /** What to say when there is none. */
  empty: ReactNode;
}

interface Ready {
  /** Told whether the selected row's Note is in view, and false when the inspector closes. */
  onReady: (ready: boolean) => void;
}

export function NoteInspector({ onReady, ...props }: Props & Ready) {
  const { row, noteId } = props;
  const [shown, setShown] = useState<Shown | null>(null);
  const [reader] = useState(() => new NoteReader(setShown));
  useEffect(() => {
    reader.follow(row, noteId);
    return () => reader.stop();
  }, [reader, row, noteId]);

  const ready = isReady(shown, noteId);
  useEffect(() => {
    onReady(ready);
    return () => onReady(false);
  }, [ready, row]);

  return <InspectorView shown={shown} {...props} />;
}

/** Whether the Note in view is the selected row's, and so may be edited. */
function isReady(shown: Shown | null, noteId: Props["noteId"]): boolean {
  return shown !== null && shown.noteId === noteId;
}

export function InspectorView({ shown, row, noteId, empty }: Props & { shown: Shown | null }) {
  // The same element while the Note is, so passing over other rows does not render its fields again.
  const editor = useMemo(() => shown && <NoteEditor key={String(shown.noteId)} noteId={shown.noteId} opened={shown.opened} />, [shown]);
  if (noteId === null) return empty;
  const ready = isReady(shown, noteId);
  return (
    <div className="relative h-full">
      <div className="h-full" inert={!ready}>
        {editor}
      </div>
      <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center has-[svg]:bg-bg/75">
        <LateSpinner key={String(row)} active={!ready && row !== null} className="size-5" />
      </div>
    </div>
  );
}
