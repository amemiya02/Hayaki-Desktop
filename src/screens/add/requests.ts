// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

/**
 * What another window asks of the Add window: a Note to start from (Create
 * Copy, AnkiConnect's guiAddCards) or a Deck and Note Type to select.
 *
 * The Add window may not exist yet when it is asked, or may still be starting,
 * so a request is sent again every 200 ms until the Add window confirms it
 * (or 20 s pass). The Add window applies each request once, however many
 * copies arrive. Ids travel as decimal strings, which events carry intact.
 */
import { emit, emitTo, listen } from "@tauri-apps/api/event";

export interface AddPrefill {
  notetypeId: bigint;
  deckId: bigint;
  fields: string[];
  tags: string[];
}

export interface AddPreset {
  deckId?: bigint;
  notetypeId?: bigint;
}

export type AddRequest = { kind: "prefill"; prefill: AddPrefill } | { kind: "preset"; preset: AddPreset };

type WireRequest =
  | { kind: "prefill"; notetypeId: string; deckId: string; fields: string[]; tags: string[] }
  | { kind: "preset"; deckId?: string; notetypeId?: string };

export interface Envelope {
  nonce: string;
  request: WireRequest;
}

const REQUEST_EVENT = "hayaki://add-request";
const ACK_EVENT = "hayaki://add-request-ack";

export function toWire(request: AddRequest): WireRequest {
  if (request.kind === "prefill") {
    const { notetypeId, deckId, fields, tags } = request.prefill;
    return { kind: "prefill", notetypeId: String(notetypeId), deckId: String(deckId), fields: [...fields], tags: [...tags] };
  }
  const wire: WireRequest = { kind: "preset" };
  if (request.preset.deckId !== undefined) wire.deckId = String(request.preset.deckId);
  if (request.preset.notetypeId !== undefined) wire.notetypeId = String(request.preset.notetypeId);
  return wire;
}

/** An id as Anki stores it: a positive 64-bit integer, written in decimal. */
export function parseId(value: unknown): bigint | undefined {
  if (typeof value !== "string" || !/^\d{1,19}$/.test(value)) return undefined;
  const id = BigInt(value);
  return id > 0n && id <= 0x7fff_ffff_ffff_ffffn ? id : undefined;
}

const strings = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((v) => typeof v === "string") ? (value as string[]) : null;

/** Reads what `toWire` wrote; anything malformed is null. */
export function fromWire(value: unknown): AddRequest | null {
  if (!value || typeof value !== "object") return null;
  const wire = value as Record<string, unknown>;
  if (wire.kind === "prefill") {
    const notetypeId = parseId(wire.notetypeId);
    const deckId = parseId(wire.deckId);
    const fields = strings(wire.fields);
    const tags = strings(wire.tags);
    if (notetypeId === undefined || deckId === undefined || !fields || !tags) return null;
    return { kind: "prefill", prefill: { notetypeId, deckId, fields, tags } };
  }
  if (wire.kind === "preset") {
    const preset: AddPreset = {};
    const deckId = parseId(wire.deckId);
    const notetypeId = parseId(wire.notetypeId);
    if (deckId !== undefined) preset.deckId = deckId;
    if (notetypeId !== undefined) preset.notetypeId = notetypeId;
    return preset.deckId === undefined && preset.notetypeId === undefined ? null : { kind: "preset", preset };
  }
  return null;
}

/* ------------------------------ Delivery ------------------------------ */

export interface DeliveryDeps {
  send(envelope: Envelope): Promise<void>;
  /** Calls the handler with each confirmed nonce; returns the stop function. */
  onAck(handler: (nonce: string) => void): () => void;
  intervalMs?: number;
  timeoutMs?: number;
}

/** Sends the envelope until the Add window confirms it. Resolves false after the timeout. */
export function deliver(envelope: Envelope, deps: DeliveryDeps): Promise<boolean> {
  const { send, onAck, intervalMs = 200, timeoutMs = 20_000 } = deps;
  return new Promise((resolve) => {
    let done = false;
    const finish = (confirmed: boolean) => {
      if (done) return;
      done = true;
      clearInterval(timer);
      clearTimeout(deadline);
      stopAck();
      resolve(confirmed);
    };
    const stopAck = onAck((nonce) => nonce === envelope.nonce && finish(true));
    const attempt = () => {
      if (!done) send(envelope).catch(() => undefined);
    };
    const timer = setInterval(attempt, intervalMs);
    const deadline = setTimeout(() => finish(false), timeoutMs);
    attempt();
  });
}

/**
 * Builds the Add window's handler for incoming envelopes: every copy is
 * confirmed, and each nonce is applied once. `seen` outlives one handler, so
 * a listener set up again (React's Strict Mode) does not apply a copy twice.
 */
export function createReceiver(
  apply: (request: AddRequest) => void,
  ack: (nonce: string) => void,
  seen: Set<string> = new Set(),
): (payload: unknown) => void {
  return (payload) => {
    if (!payload || typeof payload !== "object") return;
    const { nonce, request } = payload as Partial<Envelope>;
    if (typeof nonce !== "string" || !nonce) return;
    ack(nonce);
    if (seen.has(nonce)) return;
    const parsed = fromWire(request);
    if (!parsed) return;
    seen.add(nonce);
    if (seen.size > 64) seen.delete(seen.values().next().value as string);
    apply(parsed);
  };
}

/* ------------------------------ Tauri glue ------------------------------ */

function nonce(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** From any window: hands the request to the Add window, which may still be opening. */
export function sendAddRequest(request: AddRequest): Promise<boolean> {
  return deliver(
    { nonce: nonce(), request: toWire(request) },
    {
      send: (envelope) => emitTo("add", REQUEST_EVENT, envelope),
      onAck: (handler) => {
        const stop = listen<{ nonce?: unknown }>(ACK_EVENT, (event) => {
          if (typeof event.payload?.nonce === "string") handler(event.payload.nonce);
        });
        return () => void stop.then((unlisten) => unlisten()).catch(() => undefined);
      },
    },
  );
}

const applied = new Set<string>();

/** In the Add window: receives requests from the other windows. Returns the stop function. */
export function receiveAddRequests(apply: (request: AddRequest) => void): () => void {
  const receive = createReceiver(apply, (id) => void emit(ACK_EVENT, { nonce: id }).catch(() => undefined), applied);
  // Only ever emitted to this window, so any target will do.
  const stop = listen<unknown>(REQUEST_EVENT, (event) => receive(event.payload));
  return () => void stop.then((unlisten) => unlisten()).catch(() => undefined);
}
