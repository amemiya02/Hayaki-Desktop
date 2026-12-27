// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { useAsking } from "@/components/confirm";
import { ProgressDialog } from "@/components/ui";
import { t } from "@/lib/i18n";
import { useReplacing } from "@/lib/note-draft";
import { useSync } from "@/lib/sync";

/**
 * Covers the window while another collection takes the open one's place
 * (`lib/replace-collection.ts`), and while the core holds the collection for a
 * sync: nothing that reads it answers then, so clicks would seem to be ignored.
 * Under a sync typed text is safe, so it is taken until the dialog shows, and a
 * question on screen (AnkiConnect's permission) can be answered first. Media
 * syncs in the background and stays in the toolbar's SyncIndicator.
 */
export function ReplacingDialog() {
  const { running, what } = useReplacing();
  const locked = useSync((s) => s.locked);
  const progress = useSync((s) => s.progress);
  const share = useSync((s) => s.share);
  const asking = useAsking();
  const replacing = running > 0;
  return (
    <ProgressDialog
      open={replacing || (locked && !asking)}
      inputUntilShown={!replacing}
      title={replacing ? what : t("sync.collection")}
      note={locked ? t("sync.collectionWait") : undefined}
      share={share}
      detail={progress.join(" · ")}
    />
  );
}
