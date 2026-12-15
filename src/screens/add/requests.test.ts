// Copyright: Hayaki contributors
// License: GNU AGPL, version 3 or later; http://www.gnu.org/licenses/agpl.html

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createReceiver, deliver, fromWire, parseId, toWire, type AddRequest, type Envelope } from "./requests";

const prefill: AddRequest = {
  kind: "prefill",
  prefill: { notetypeId: 1_700_000_000_123n, deckId: 9_007_199_254_740_993n, fields: ["<b>front</b>", ""], tags: ["vocab"] },
};

describe("Add requests on the wire", () => {
  it("carry 64-bit ids intact", () => {
    const wire = toWire(prefill);
    expect(JSON.parse(JSON.stringify(wire))).toEqual(wire);
    expect(fromWire(JSON.parse(JSON.stringify(wire)))).toEqual(prefill);
  });

  it("carry a preset with only the parts given", () => {
    const preset: AddRequest = { kind: "preset", preset: { deckId: 42n } };
    expect(toWire(preset)).toEqual({ kind: "preset", deckId: "42" });
    expect(fromWire(toWire(preset))).toEqual(preset);
  });

  it("refuse malformed requests", () => {
    expect(fromWire(null)).toBeNull();
    expect(fromWire({ kind: "prefill", notetypeId: "1", deckId: "x", fields: [], tags: [] })).toBeNull();
    expect(fromWire({ kind: "prefill", notetypeId: "1", deckId: "2", fields: [3], tags: [] })).toBeNull();
    expect(fromWire({ kind: "preset" })).toBeNull();
    expect(fromWire({ kind: "other" })).toBeNull();
  });

  it("read ids as Anki stores them", () => {
    expect(parseId("1")).toBe(1n);
    expect(parseId("9223372036854775807")).toBe(9_223_372_036_854_775_807n);
    expect(parseId("9223372036854775808")).toBeUndefined();
    expect(parseId("0")).toBeUndefined();
    expect(parseId("-1")).toBeUndefined();
    expect(parseId(5)).toBeUndefined();
    expect(parseId(null)).toBeUndefined();
  });
});

describe("delivering a request to the Add window", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const envelope: Envelope = { nonce: "n1", request: toWire(prefill) };

  it("sends again until the window confirms", async () => {
    let ack: ((nonce: string) => void) | null = null;
    const stopAck = vi.fn();
    const send = vi.fn(async () => undefined);
    const result = deliver(envelope, { send, onAck: (h) => ((ack = h), stopAck), intervalMs: 200, timeoutMs: 5000 });
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(600);
    expect(send).toHaveBeenCalledTimes(4);
    ack!("another");
    await vi.advanceTimersByTimeAsync(200);
    expect(send).toHaveBeenCalledTimes(5);
    ack!("n1");
    await expect(result).resolves.toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(send).toHaveBeenCalledTimes(5);
    expect(stopAck).toHaveBeenCalledOnce();
  });

  it("gives up after the timeout", async () => {
    const send = vi.fn(() => Promise.reject(new Error("no window")));
    const result = deliver(envelope, { send, onAck: () => () => undefined, intervalMs: 200, timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toBe(false);
    const sent = send.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(send.mock.calls.length).toBe(sent);
  });
});

describe("receiving requests in the Add window", () => {
  it("confirms every copy and applies each request once", () => {
    const apply = vi.fn();
    const ack = vi.fn();
    const receive = createReceiver(apply, ack);
    const envelope: Envelope = { nonce: "n1", request: toWire(prefill) };
    receive(envelope);
    receive(envelope);
    expect(ack).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenCalledOnce();
    expect(apply).toHaveBeenCalledWith(prefill);
  });

  it("applies once across receivers that share what they have seen", () => {
    const apply = vi.fn();
    const seen = new Set<string>();
    const envelope: Envelope = { nonce: "n2", request: toWire(prefill) };
    createReceiver(apply, () => undefined, seen)(envelope);
    createReceiver(apply, () => undefined, seen)(envelope);
    expect(apply).toHaveBeenCalledOnce();
  });

  it("ignores what is not a request", () => {
    const apply = vi.fn();
    const ack = vi.fn();
    const receive = createReceiver(apply, ack);
    receive(null);
    receive({ request: toWire(prefill) });
    receive({ nonce: "n3", request: { kind: "prefill" } });
    expect(apply).not.toHaveBeenCalled();
    expect(ack).toHaveBeenCalledTimes(1);
  });
});
