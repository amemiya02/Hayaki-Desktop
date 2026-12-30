// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * The Note Type the Add window shows. The window can stay open for days while
 * its fields and templates are edited elsewhere, and the core takes a Note
 * Type as a whole: a field missing from what is sent is deleted from every
 * Note. So a change starts from the Note Type as the collection has it, never
 * from the one on screen, and the screen follows changes made elsewhere.
 */
import { carryFields } from "@/components/editor/markup";
import * as core from "@/lib/anki/generated/core";
import type { Note } from "@/lib/anki/proto/anki/notes_pb";
import type { Notetype, Notetype_Field } from "@/lib/anki/proto/anki/notetypes_pb";
import { onCollectionChange } from "@/lib/anki/transport";

/** Changes made in the Add window carry this origin. */
export const ORIGIN = "add";

export interface Shown {
  notetype: Notetype | null;
  fields: string[];
}

/** Reads a Note Type and an empty Note of it. What is typed by then carries over by field name. */
export async function readNotetype(ntid: bigint, shown: () => Shown): Promise<{ notetype: Notetype; template: Note; fields: string[] }> {
  const [notetype, template] = await Promise.all([core.getNotetype({ ntid }), core.newNote({ ntid })]);
  const { notetype: previous, fields } = shown();
  return {
    notetype,
    template,
    fields: previous
      ? carryFields(
          previous.fields.map((f) => f.name),
          fields,
          notetype.fields.map((f) => f.name),
          template.fields,
        )
      : [...template.fields],
  };
}

/** Runs after any window changed a Note Type; returns the unsubscribe function. */
export function onNotetypeChange(changed: () => void): () => void {
  return onCollectionChange(({ changes }) => {
    if (changes.notetype) changed();
  });
}

/** Names repeat and change; newer fields also have an id that does not. */
function sameField(fields: Notetype_Field[], { name, config }: Notetype_Field): Notetype_Field | undefined {
  const byId = config?.id === undefined ? undefined : fields.find((f) => f.config?.id === config.id);
  return byId ?? fields.find((f) => f.name === name);
}

let pinning: Promise<unknown> = Promise.resolve();

/** Pins or unpins a field of the Note Type on screen. One at a time: each starts from what the one before it saved. */
export function pinField(shown: Notetype, index: number, sticky: boolean): Promise<void> {
  const pinned = pinning.then(async () => {
    const notetype = await core.getNotetype({ ntid: shown.id });
    const config = sameField(notetype.fields, shown.fields[index])?.config;
    if (!config) return;
    config.sticky = sticky;
    await core.updateNotetype(notetype, { origin: ORIGIN });
  });
  pinning = pinned.catch(() => undefined);
  return pinned;
}
