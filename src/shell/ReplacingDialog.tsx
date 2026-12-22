// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { ProgressDialog } from "@/components/ui";
import { useReplacing } from "@/lib/note-draft";
import { useSync } from "@/lib/sync";

/** Covers the window while another collection takes the open one's place (`lib/replace-collection.ts`). */
export function ReplacingDialog() {
  const { running, what } = useReplacing();
  const progress = useSync((s) => s.progress);
  return <ProgressDialog open={running > 0} title={what} detail={progress.join(" · ")} />;
}
