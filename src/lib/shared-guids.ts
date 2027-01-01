// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/** Notes that share a GUID, and their repair. The work is done beside the core, in src-tauri/src/shared_guids.rs. */
import { fromBinary } from "@bufbuild/protobuf";
import { invoke } from "@tauri-apps/api/core";

import { OpChangesWithCountSchema } from "@/lib/anki/proto/anki/collection_pb";
import { announceChanges } from "@/lib/anki/transport";

import { saveDrafts } from "./note-draft";
import { te } from "./strings/editor";
import { tsg } from "./strings/shared-guids";
import { withoutCollectionSync } from "./sync";

/** How many Notes have a GUID that another Note has too. */
export function countSharedGuids(): Promise<number> {
  return invoke<number>("shared_guids_count");
}

/** Gives every Note that shares a GUID one of its own, as one step to undo. Says how many got one. */
export function giveOwnGuids(): Promise<number> {
  return withoutCollectionSync(async () => {
    // An editor saves its Note with the GUID it read. So what was typed goes first, and the
    // editor reads the Note again after the change; text that stays behind would bring the old GUID back.
    if (!(await saveDrafts())) throw new Error(te("leftUnsaved"));
    const reply = await invoke<ArrayBuffer>("shared_guids_repair", { step: tsg("step") });
    const { count, changes } = fromBinary(OpChangesWithCountSchema, new Uint8Array(reply));
    if (changes) announceChanges(changes);
    return count;
  });
}
