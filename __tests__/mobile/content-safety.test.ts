/** @jest-environment node */
import type { SellerOrder } from "@self-sown/domain";
import {
  buildReport,
  hasContentWarning,
  maskBlockedOrderHistory,
  setMuteListAccount,
  updateBlockedAccounts,
} from "../../apps/mobile/lib/content-safety";

const owner = "a".repeat(64);
const target = "b".repeat(64);
const other = "c".repeat(64);

describe("mobile content safety", () => {
  it("builds NIP-56 account and public-event reports without private data", () => {
    expect(
      buildReport({ owner, pubkey: target, reason: "spam", createdAt: 10 })
    ).toEqual({
      kind: 1984,
      created_at: 10,
      content: "",
      tags: [["p", target, "spam"]],
    });
    const event = buildReport({
      owner,
      pubkey: target,
      eventId: other,
      reason: "nudity",
    });
    expect(event.tags).toEqual([
      ["p", target],
      ["e", other, "nudity"],
    ]);
    expect(event.content).toBe("");
    expect(Object.keys(event).sort()).toEqual([
      "content",
      "created_at",
      "kind",
      "tags",
    ]);
  });
  it("rejects self-reporting, invalid identities, IDs, and unknown reasons", () => {
    expect(() =>
      buildReport({ owner, pubkey: owner, reason: "spam" })
    ).toThrow();
    expect(() =>
      buildReport({ owner, pubkey: "bad", reason: "spam" })
    ).toThrow();
    expect(() =>
      buildReport({
        owner,
        pubkey: target,
        eventId: "private-order",
        reason: "spam",
      })
    ).toThrow();
    expect(() =>
      buildReport({ owner, pubkey: target, reason: "invalid" as "spam" })
    ).toThrow();
  });
  it("adds and removes only the requested block, without mutating inputs", () => {
    const original = [other];
    expect(
      updateBlockedAccounts(original, owner, target.toUpperCase(), true)
    ).toEqual([other, target]);
    expect(original).toEqual([other]);
    expect(updateBlockedAccounts([other, target], owner, target, true)).toEqual(
      [other, target]
    );
    expect(
      updateBlockedAccounts([other, target], owner, target, false)
    ).toEqual([other]);
    expect(() => updateBlockedAccounts([], owner, owner, true)).toThrow();
  });
  it("preserves unrelated public and encrypted NIP-51 entries", () => {
    const publicTags = [
      ["p", target],
      ["p", other],
      ["t", "topic"],
      ["word", "spoiler"],
      ["e", owner],
    ];
    const privateTags = [
      ["p", target],
      ["word", "private-word"],
    ];
    const blocked = setMuteListAccount(publicTags, privateTags, target, true);
    expect(blocked.publicTags).toEqual(publicTags.slice(1));
    expect(blocked.privateTags).toEqual([
      ["word", "private-word"],
      ["p", target],
    ]);
    const unblocked = setMuteListAccount(
      publicTags,
      privateTags,
      target,
      false
    );
    expect(unblocked.privateTags).toEqual([["word", "private-word"]]);
    expect(publicTags[0]).toEqual(["p", target]);
  });
  it.each([
    [["content-warning"]],
    [["content-warning", "sensitive"]],
    [["L", "content-warning"]],
    [["l", "sensitive", "content-warning"]],
  ])("recognizes NIP-36 warnings: %j", (...tags) => {
    expect(hasContentWarning({ tags: tags as string[][] })).toBe(true);
  });
  it("does not treat unrelated tags as warnings", () => {
    expect(
      hasContentWarning({ tags: [["title", "Content-warning guide"]] })
    ).toBe(false);
  });
  it("hides blocked incoming history while preserving fulfillment and unrelated orders", () => {
    const order = {
      buyerPubkey: target,
      orderId: "order",
      history: [{ subject: "Order" }],
      unread: true,
      amount: 12,
      address: "Delivery address",
      status: "confirmed",
    } as unknown as SellerOrder;
    const unrelated = { ...order, orderId: "other", buyerPubkey: other };
    const result = maskBlockedOrderHistory([order, unrelated], [target]);
    expect(result[0]).toEqual({ ...order, history: [], unread: false });
    expect(result[1]).toBe(unrelated);
    expect(order.history).toHaveLength(1);
    expect(maskBlockedOrderHistory([order], [])[0]).toBe(order);
  });
  it("does not expose incoming history before a block list is available", () => {
    const order = {
      history: [{ subject: "Order" }],
      unread: true,
    } as unknown as SellerOrder;
    expect(maskBlockedOrderHistory([order], undefined)[0]).toEqual({
      history: [],
      unread: false,
    });
  });
});
