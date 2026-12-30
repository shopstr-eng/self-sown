import {
  getDefaultBlossomServer,
  getDefaultMint,
  getDefaultRelays,
  getLocalStorageData,
  LogOut,
  clearIdentitySignInSession,
} from "../nostr-helper-functions";

describe("getLocalStorageData", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    jest.restoreAllMocks();
  });

  it("returns safe defaults for missing keys", () => {
    const data = getLocalStorageData();

    expect(data.relays).toEqual(getDefaultRelays());
    expect(data.mints).toEqual([getDefaultMint()]);
    expect(data.blossomServers).toEqual([getDefaultBlossomServer()]);
    expect(data.tokens).toEqual([]);
    expect(data.history).toEqual([]);
  });

  it("recovers from malformed JSON in critical keys", () => {
    localStorage.setItem("relays", "{bad");
    localStorage.setItem("readRelays", "{bad");
    localStorage.setItem("writeRelays", "{bad");
    localStorage.setItem("mints", "{bad");
    localStorage.setItem("blossomServers", "{bad");
    localStorage.setItem("tokens", "{bad");
    localStorage.setItem("history", "{bad");
    localStorage.setItem("bunkerRelays", "{bad");
    localStorage.setItem("signer", "{bad");

    expect(() => getLocalStorageData()).not.toThrow();

    const data = getLocalStorageData();
    expect(data.relays).toEqual(getDefaultRelays());
    expect(data.readRelays).toEqual([]);
    expect(data.writeRelays).toEqual([]);
    expect(data.mints).toEqual([getDefaultMint()]);
    expect(data.blossomServers).toEqual([getDefaultBlossomServer()]);
    expect(data.tokens).toEqual([]);
    expect(data.history).toEqual([]);
    expect(data.bunkerRelays).toEqual([]);
  });

  it("falls back to signInMethod signer when stored signer shape is invalid", () => {
    localStorage.setItem("signInMethod", "extension");
    localStorage.setItem("signer", JSON.stringify({ type: "nip46" }));

    const data = getLocalStorageData();

    expect(data.signer).toEqual({ type: "nip07" });
  });

  it("keeps valid stored signer shape", () => {
    localStorage.setItem(
      "signer",
      JSON.stringify({
        type: "nsec",
        encryptedPrivKey: "ncryptsec1mock",
      })
    );

    const data = getLocalStorageData();

    expect(data.signer).toEqual({
      type: "nsec",
      encryptedPrivKey: "ncryptsec1mock",
    });
  });

  it("removes a legacy NSEC passphrase without discarding its encrypted key", () => {
    const legacySigner = {
      type: "nsec",
      encryptedPrivKey: "ncryptsec-dummy-ciphertext",
      pubkey: "dummy-pubkey",
      passphrase: "dummy-email-password",
    };
    localStorage.setItem("signer", JSON.stringify(legacySigner));

    const data = getLocalStorageData();

    expect(data.signer).toEqual({
      type: "nsec",
      encryptedPrivKey: "ncryptsec-dummy-ciphertext",
      pubkey: "dummy-pubkey",
    });
    expect(JSON.parse(localStorage.getItem("signer")!)).toEqual(data.signer);
    expect(localStorage.getItem("signer")).not.toContain(
      "dummy-email-password"
    );
  });

  it("migrates a legacy OAuth passphrase to safe metadata", () => {
    localStorage.setItem("authProvider", "apple");
    localStorage.setItem("authEmail", "oauth-user@example.test");
    localStorage.setItem(
      "signer",
      JSON.stringify({
        type: "nsec",
        encryptedPrivKey: "ncryptsec-oauth-ciphertext",
        pubkey: "oauth-pubkey",
        passphrase: "oauth-apple-oauth-user@example.test",
      })
    );

    const data = getLocalStorageData();

    expect(data.signer).toEqual({
      type: "nsec",
      encryptedPrivKey: "ncryptsec-oauth-ciphertext",
      pubkey: "oauth-pubkey",
      oauthProvider: "apple",
      oauthEmail: "oauth-user@example.test",
    });
    expect(localStorage.getItem("signer")).not.toContain(
      "oauth-apple-oauth-user@example.test"
    );
  });

  it("keeps legacy NWC credentials recoverable while using only session storage", () => {
    localStorage.setItem(
      "nwcString",
      "nostr+walletconnect://wallet.example?secret=secret"
    );

    expect(getLocalStorageData().nwcString).toContain("secret=secret");
    expect(localStorage.getItem("nwcString")).toContain("secret=secret");
    expect(sessionStorage.getItem("nwcString")).toContain("secret=secret");
  });

  it("does not delete legacy NIP-46 credentials before encryption succeeds", () => {
    localStorage.setItem("signInMethod", "bunker");
    localStorage.setItem("clientPrivkey", "legacy-app-key");
    localStorage.setItem("bunkerRemotePubkey", "legacy-bunker");
    localStorage.setItem("bunkerSecret", "legacy-capability");
    localStorage.setItem(
      "bunkerRelays",
      JSON.stringify(["wss://relay.example"])
    );

    expect(getLocalStorageData().signer).toEqual(
      expect.objectContaining({ type: "nip46", appPrivKey: "legacy-app-key" })
    );
    expect(localStorage.getItem("clientPrivkey")).toBe("legacy-app-key");
    expect(localStorage.getItem("bunkerSecret")).toBe("legacy-capability");
  });
});

describe("LogOut", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("sweeps session-remembered sign-in passphrases", () => {
    localStorage.setItem(
      "signer",
      JSON.stringify({
        type: "nsec",
        encryptedPrivKey: "ncryptsec-dummy",
        passphrase: "dummy-password",
      })
    );
    sessionStorage.setItem("remembered-passphrase:default", "pw1");
    sessionStorage.setItem("remembered-passphrase:somepubkey", "pw2");
    sessionStorage.setItem("unrelated", "keep");

    LogOut();

    expect(sessionStorage.getItem("remembered-passphrase:default")).toBeNull();
    expect(
      sessionStorage.getItem("remembered-passphrase:somepubkey")
    ).toBeNull();
    expect(sessionStorage.getItem("unrelated")).toBe("keep");
    expect(localStorage.getItem("signer")).toBeNull();
  });

  it("clears only the matching identity's sign-in state and preserves wallet/preferences", () => {
    localStorage.setItem("userPubkey", "owner-a");
    localStorage.setItem("signer", JSON.stringify({ type: "nip07" }));
    localStorage.setItem("encryptedPrivateKey", "encrypted-key");
    localStorage.setItem("nwcInfo", "wallet-info");
    localStorage.setItem("history", "wallet-history");
    localStorage.setItem("relays", '["wss://relay.example"]');
    sessionStorage.setItem("remembered-passphrase:owner-a", "unlock");
    sessionStorage.setItem("nwcString", "nostr+walletconnect://secret");

    expect(clearIdentitySignInSession("owner-b")).toBe(false);
    expect(localStorage.getItem("signer")).not.toBeNull();

    expect(clearIdentitySignInSession("owner-a")).toBe(true);
    expect(localStorage.getItem("userPubkey")).toBeNull();
    expect(localStorage.getItem("signer")).toBeNull();
    expect(localStorage.getItem("encryptedPrivateKey")).toBeNull();
    expect(localStorage.getItem("nwcInfo")).toBe("wallet-info");
    expect(localStorage.getItem("history")).toBe("wallet-history");
    expect(localStorage.getItem("relays")).toBe('["wss://relay.example"]');
    expect(sessionStorage.getItem("remembered-passphrase:owner-a")).toBeNull();
    expect(sessionStorage.getItem("nwcString")).toBe(
      "nostr+walletconnect://secret"
    );
  });
});
