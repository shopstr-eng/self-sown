import {
  DELETED_ACCOUNT_LABEL,
  isAddressLikeIdentifier,
  isDeletedNostrProfile,
  resolvePublicDisplayName,
  shortPubkeyLabel,
} from "@/utils/profile-display";

describe("profile display helpers", () => {
  it("treats nip05 and npub strings as address-like identifiers", () => {
    expect(isAddressLikeIdentifier("self-sown@self-sown.com")).toBe(true);
    expect(isAddressLikeIdentifier("calfatfootdairy@zaps.lol")).toBe(true);
    expect(isAddressLikeIdentifier("npub1abc123")).toBe(true);
    expect(isAddressLikeIdentifier("The Calf At Foot Dairy")).toBe(false);
  });

  it("prefers shop name, then display name, then profile name", () => {
    expect(
      resolvePublicDisplayName({
        shopName: "The Calf At Foot Dairy",
        displayName: "The Calf at Foot Dairy",
        name: "thecalfatfootdairy",
      })
    ).toBe("The Calf At Foot Dairy");

    expect(
      resolvePublicDisplayName({
        displayName: "Self-sown",
        name: "self-sown",
      })
    ).toBe("Self-sown");
  });

  it("does not use an address-like identifier when a human name exists", () => {
    expect(
      resolvePublicDisplayName({
        shopName: "self-sown@self-sown.com",
        displayName: "Self-sown",
        name: "self-sown",
      })
    ).toBe("Self-sown");
  });

  it("detects deleted Nostr profiles from the deleted flag or tombstone copy", () => {
    expect(
      isDeletedNostrProfile({
        name: "Deleted Account",
        display_name: "Deleted Account",
        about: "Deleted Account",
        deleted: true,
      })
    ).toBe(true);
    expect(
      isDeletedNostrProfile(
        JSON.stringify({
          name: "Deleted Account",
          about: "Deleted Account",
        })
      )
    ).toBe(true);
    expect(isDeletedNostrProfile({ name: "GreatGhee" })).toBe(false);
  });

  it("labels deleted sellers as Deleted Account even when a shop name remains", () => {
    expect(
      resolvePublicDisplayName({
        shopName: "GreatGhee",
        displayName: "Deleted Account",
        deleted: true,
      })
    ).toBe(DELETED_ACCOUNT_LABEL);
  });

  it("shortens a leftover npub fallback", () => {
    expect(shortPubkeyLabel("npub1abcdefghijklmnop")).toBe("npub1abcdefg…");
  });
});
