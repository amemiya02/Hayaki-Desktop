// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Importing files. A Deck package (`.apkg`) merges into the open collection
 * after its options are chosen. A collection package (`.colpkg`) replaces it,
 * after the person confirms and a backup has been made. CSV and text files
 * open the import screen with field mapping.
 */
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { create } from "zustand";

import { confirm } from "@/components/confirm";

import { t, tr } from "./i18n";
import { useNav } from "./nav";
import { askAboutOpenWork, replaceCollection } from "./replace-collection";
import { ti } from "./strings/import";

interface PackageRequest {
  path: string;
  close: () => void;
}

/** The Deck packages waiting for their options, the first of them on screen (screens/import-csv/host.tsx). */
export const usePackageImport = create<{ queue: PackageRequest[]; serial: number }>(() => ({ queue: [], serial: 0 }));

/**
 * Shows the options for importing `path`; the dialog runs the import. A file
 * that comes while another is imported waits its turn. Resolves when the
 * dialog closes.
 */
function showPackageImport(path: string): Promise<void> {
  return new Promise((resolve) => {
    const request: PackageRequest = {
      path,
      close: () => {
        usePackageImport.setState((s) => ({ queue: s.queue.filter((r) => r !== request), serial: s.serial + 1 }));
        resolve();
      },
    };
    usePackageImport.setState((s) => ({ queue: [...s.queue, request] }));
  });
}

async function restoreCollection(file: string): Promise<void> {
  const ok = await confirm({
    title: t("import.replaceTitle"),
    message: t("import.replaceMessage"),
    confirm: t("import.replaceConfirm"),
    danger: true,
  });
  if (!ok || !(await askAboutOpenWork())) return;
  try {
    await replaceCollection(tr("importing-importing-collection"), () => invoke("collection_import_colpkg", { path: file }));
    toast.success(t("import.replaced"));
  } catch (error) {
    toast.error(t("import.failed"), { description: error instanceof Error ? error.message : String(error) });
  }
}

/** Imports `path`, or a file the person chooses. Resolves when they are done with it. */
export async function importPackage(path?: string): Promise<void> {
  const file =
    path ??
    (await open({
      multiple: false,
      directory: false,
      filters: [
        { name: tr("importing-all-supported-formats", { val: "" }).trim(), extensions: ["apkg", "colpkg", "csv", "tsv", "txt"] },
        { name: ti("anki"), extensions: ["apkg", "colpkg"] },
        { name: ti("text"), extensions: ["csv", "tsv", "txt"] },
      ],
    }));
  if (!file || Array.isArray(file)) return;
  if (file.toLowerCase().endsWith(".colpkg")) return restoreCollection(file);
  if (/\.(csv|tsv|txt)$/i.test(file)) return useNav.getState().go({ name: "import-csv", path: file });
  return showPackageImport(file);
}
