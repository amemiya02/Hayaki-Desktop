// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { useEffect, useState } from "react";

import { usePackageImport } from "@/lib/import";

import type { PackageImportDialog } from "./PackageImport";

/**
 * Mounted once in the app shell. The dialog loads with the first package. Not
 * lazy(): React holds back what follows an empty fallback for 300 ms.
 */
export function PackageImportHost() {
  const { queue, serial } = usePackageImport();
  const [Dialog, setDialog] = useState<typeof PackageImportDialog | null>(null);
  const waiting = queue.length > 0;
  useEffect(() => {
    if (waiting) void import("./PackageImport").then((m) => setDialog(() => m.PackageImportDialog));
  }, [waiting]);
  if (!queue[0] || !Dialog) return null;
  return <Dialog key={serial} path={queue[0].path} onClose={queue[0].close} />;
}
