/** @jest-environment node */
import { createDeletionClient } from "../../packages/nostr/src/data-deletion";
import { finalizeEvent, generateSecretKey } from "nostr-tools";
import type { DeletionReceipt } from "@self-sown/domain";
const publish = jest.fn();
const close = jest.fn();
jest.mock("nostr-tools", () => ({
  ...jest.requireActual("nostr-tools"),
  SimplePool: jest.fn().mockImplementation(() => ({ publish, close })),
}));
const secret = generateSecretKey();
const template = {
  kind: 5,
  content: "delete",
  created_at: Math.floor(Date.now() / 1000),
  tags: [["e", "a".repeat(64)]],
};
const receipt: DeletionReceipt = {
  id: "a3720309-38d9-4d37-9367-a6520eb5c843",
  mode: "data",
  categories: ["content"],
  status: "prepared",
  eventCount: 1,
  counts: { cachedEvents: 1 },
  blockers: [],
  retained: [],
  relays: ["wss://ok.example", "wss://failed.example"],
  relayResults: [],
  templates: [template],
};
beforeEach(() => jest.clearAllMocks());
it("does not remove local data if the user's actual signer declines the deletion", async () => {
  const fetcher = jest.fn();
  const client = createDeletionClient({
    baseUrl: "https://example.invalid",
    relays: receipt.relays,
    sign: async () => {
      throw new Error("Signer declined");
    },
    fetchImpl: fetcher,
  });
  await expect(client.execute(receipt)).rejects.toThrow(/declined/);
  expect(fetcher).not.toHaveBeenCalled();
});
it("refuses an extension/remote signer that switched away from the displayed account", async () => {
  const fetcher = jest.fn();
  const client = createDeletionClient({
    baseUrl: "https://example.invalid",
    expectedPubkey: "f".repeat(64),
    relays: receipt.relays,
    sign: async (t) =>
      finalizeEvent({ ...t, tags: t.tags.map((tag) => [...tag]) }, secret),
    fetchImpl: fetcher,
  });
  await expect(
    client.prepare({ mode: "data", categories: ["content"] }, receipt.id)
  ).rejects.toThrow(/different Nostr identity/);
  expect(fetcher).not.toHaveBeenCalled();
});
it("records relay rejection separately from successful local deletion", async () => {
  const signed = finalizeEvent(
    { ...template, tags: template.tags.map((t) => [...t]) },
    secret
  );
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ...receipt,
        status: "local_removed",
        signedEvents: [signed],
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...receipt, status: "partial" }),
    });
  publish.mockImplementation(([relay]: string[]) => [
    relay === "wss://ok.example"
      ? Promise.resolve("ok")
      : Promise.reject(new Error("rejected")),
  ]);
  const client = createDeletionClient({
    baseUrl: "https://example.invalid",
    relays: receipt.relays,
    sign: async (t) =>
      finalizeEvent({ ...t, tags: t.tags.map((tag) => [...tag]) }, secret),
    fetchImpl: fetcher,
  });
  expect((await client.execute(receipt)).status).toBe("partial");
  const executeBody = JSON.parse(fetcher.mock.calls[0]![1].body);
  expect(executeBody.operation).toBe("execute");
  const report = JSON.parse(fetcher.mock.calls[1]![1].body);
  expect(report.results).toEqual([
    expect.objectContaining({
      relay: "wss://ok.example",
      accepted: 1,
      failed: 0,
      acceptedEventIds: [signed.id],
    }),
    { relay: "wss://failed.example", accepted: 0, failed: 1 },
  ]);
  expect(close).toHaveBeenCalled();
});
it("can retry public deletion events after credentials have been removed server-side", async () => {
  const signed = finalizeEvent(
    { ...template, tags: template.tags.map((t) => [...t]) },
    secret
  );
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ...receipt,
        status: "partial",
        signedEvents: [signed],
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...receipt, status: "completed" }),
    });
  publish.mockImplementation(() => [Promise.resolve("ok")]);
  const signer = jest.fn(async (t: any) =>
    finalizeEvent(
      { ...t, tags: t.tags.map((tag: string[]) => [...tag]) },
      secret
    )
  );
  const client = createDeletionClient({
    baseUrl: "https://example.invalid",
    relays: receipt.relays,
    sign: signer,
    fetchImpl: fetcher,
  });
  await client.retryRelays(receipt.id);
  expect(signer.mock.calls.every(([event]) => event.kind === 27235)).toBe(true);
  expect(publish).toHaveBeenCalledTimes(2);
});
it("does not resend batches a relay already acknowledged", async () => {
  const events = [template, { ...template, content: "second deletion" }].map(
    (t) => finalizeEvent({ ...t, tags: t.tags.map((tag) => [...tag]) }, secret)
  );
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ...receipt,
        status: "partial",
        signedEvents: events,
        relayResults: [
          {
            relay: receipt.relays[0],
            accepted: 1,
            failed: 1,
            acceptedEventIds: [events[0]!.id],
          },
          {
            relay: receipt.relays[1],
            accepted: 2,
            failed: 0,
            acceptedEventIds: events.map((event) => event.id),
          },
        ],
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...receipt, status: "completed" }),
    });
  publish.mockImplementation(() => [Promise.resolve("ok")]);
  const client = createDeletionClient({
    baseUrl: "https://example.invalid",
    relays: receipt.relays,
    sign: async (t) =>
      finalizeEvent({ ...t, tags: t.tags.map((tag) => [...tag]) }, secret),
    fetchImpl: fetcher,
  });
  await client.retryRelays(receipt.id);
  expect(publish).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenCalledWith([receipt.relays[0]], events[1]);
});
it("reports unattempted batches as pending instead of false success when foreground time runs out", async () => {
  const events = [template, { ...template, content: "second deletion" }].map(
    (t) => finalizeEvent({ ...t, tags: t.tags.map((tag) => [...tag]) }, secret)
  );
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ...receipt,
        status: "partial",
        signedEvents: events,
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...receipt, status: "partial" }),
    });
  let now = Date.now();
  const clock = jest.spyOn(Date, "now").mockImplementation(() => now);
  publish.mockImplementation(() => [
    Promise.resolve().then(() => {
      now += 31000;
      return "ok";
    }),
  ]);
  try {
    const client = createDeletionClient({
      baseUrl: "https://example.invalid",
      relays: receipt.relays,
      sign: async (t) =>
        finalizeEvent({ ...t, tags: t.tags.map((tag) => [...tag]) }, secret),
      fetchImpl: fetcher,
    });
    await client.retryRelays(receipt.id);
    const report = JSON.parse(fetcher.mock.calls[1]![1].body);
    expect(
      report.results.some(
        (result: { pending?: number }) => (result.pending ?? 0) > 0
      )
    ).toBe(true);
    expect(
      report.results.every(
        (result: { accepted: number }) => result.accepted < events.length
      )
    ).toBe(true);
  } finally {
    clock.mockRestore();
  }
});
