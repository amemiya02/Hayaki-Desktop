// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * Opening the Add window with something to start from, and the Add window's
 * queue of such requests.
 *
 * The other windows call `openAddWindowWith`: it opens the Add window (or
 * brings it forward) and hands it the request (see ./requests). Inside the Add
 * window, requests wait in `useAddRequests` until the Add screen takes them.
 */
import { create } from "zustand";

import * as core from "@/lib/anki/generated/core";
import { openAddWindow } from "@/shell/window-bridge";

import { sendAddRequest, type AddPrefill, type AddPreset, type AddRequest } from "./requests";

export type { AddPrefill, AddPreset, AddRequest };

/* ------------------------------ From another window ------------------------------ */

/**
 * Opens the Add window (⌘N, A), or brings it forward, and hands it a Note to
 * start from or a Deck and Note Type to select. Resolves once the window is
 * open; the request follows as soon as the window can take it.
 */
export async function openAddWindowWith(request?: AddRequest): Promise<void> {
  await openAddWindow();
  if (request) void sendAddRequest(request);
}

/** Anki's Create Copy: opens Add with the Note's type, fields and tags, in the given Deck. */
export async function openAddCopy(noteId: bigint, deckId: bigint): Promise<void> {
  const note = await core.getNote({ nid: noteId });
  await openAddWindowWith({
    kind: "prefill",
    prefill: { notetypeId: note.notetypeId, deckId, fields: [...note.fields], tags: [...note.tags] },
  });
}

/* ------------------------------ In the Add window ------------------------------ */

interface AddRequestQueue {
  queue: AddRequest[];
}

/** Requests waiting for the Add screen, oldest first. */
export const useAddRequests = create<AddRequestQueue>(() => ({ queue: [] }));

export function queueAddRequest(request: AddRequest): void {
  useAddRequests.setState((s) => ({ queue: [...s.queue, request] }));
}

/** Hands the waiting requests over once; later calls get only what arrived since. */
export function takeAddRequests(): AddRequest[] {
  const { queue } = useAddRequests.getState();
  if (queue.length) useAddRequests.setState({ queue: [] });
  return queue;
}
