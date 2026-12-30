// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Choosing the image, apart from the editor, which loads once there is one to draw on. */
import { open as openDialog } from "@tauri-apps/plugin-dialog";

import { tr } from "@/lib/i18n";
import { useNav } from "@/lib/nav";

/** Upstream's `pics` (aqt/editor.py). */
export const IMAGE_EXTENSIONS = ["avif", "gif", "ico", "jpeg", "jpg", "png", "svg", "webp"];

export async function chooseImage(): Promise<string | null> {
  const chosen = await openDialog({
    multiple: false,
    directory: false,
    title: tr("editing-add-media"),
    filters: [{ name: tr("editing-media"), extensions: IMAGE_EXTENSIONS }],
  });
  return typeof chosen === "string" ? chosen : null;
}

/** Opens the image dialog, then the Image Occlusion screen for a new Note. */
export async function startImageOcclusion(notetypeId?: bigint): Promise<void> {
  const imagePath = await chooseImage();
  if (!imagePath) return;
  useNav.getState().go({ name: "image-occlusion", mode: { kind: "add", imagePath, notetypeId } });
}
