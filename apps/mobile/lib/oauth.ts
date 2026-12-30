import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import { createSellerSessionFromNsec } from "@self-sown/nostr";
import { getApiBaseUrl } from "./api-base-url";

let active = false;

export async function signInWithOAuth(provider: "google" | "apple") {
  if (active) throw new Error("A sign-in window is already open.");
  active = true;
  try {
    const base = getApiBaseUrl();
    if (new URL(base).protocol !== "https:") {
      throw new Error("Google and Apple sign-in require an HTTPS API host.");
    }
    const verifier = Array.from(await Crypto.getRandomBytesAsync(32), (byte) =>
      byte.toString(16).padStart(2, "0")
    ).join("");
    const challenge = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      verifier
    );
    const url = new URL("/api/auth/oauth-redirect", base);
    url.searchParams.set("provider", provider);
    url.searchParams.set("flow", "seller");
    url.searchParams.set(
      "redirect_uri",
      new URL("/api/auth/oauth-callback", base).toString()
    );
    url.searchParams.set("mobile_challenge", challenge);
    const result = await WebBrowser.openAuthSessionAsync(
      url.toString(),
      "selfsown://oauth-return"
    );
    if (result.type !== "success") return null;
    const callback = new URL(result.url);
    const code = callback.searchParams.get("code");
    if (
      callback.protocol !== "selfsown:" ||
      callback.hostname !== "oauth-return" ||
      callback.pathname !== "" ||
      callback.searchParams.get("state") !== challenge
    ) {
      throw new Error("Invalid sign-in response. Please try again.");
    }
    if (callback.searchParams.get("error") === "cancelled") return null;
    if (callback.searchParams.has("error"))
      throw new Error("Sign-in failed. Please try again.");
    if (!code || !/^[a-f0-9]{64}$/.test(code))
      throw new Error("Invalid sign-in response. Please try again.");
    const response = await fetch(
      new URL("/api/auth/mobile-oauth-handoff", base).toString(),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, verifier }),
        signal: AbortSignal.timeout(30_000),
      }
    );
    const account = await response.json();
    if (!response.ok)
      throw new Error(account.error ?? "Could not finish sign-in.");
    if (account.provider !== provider || typeof account.pubkey !== "string") {
      throw new Error("Invalid sign-in account.");
    }
    const session = createSellerSessionFromNsec(account.nsec, {
      authMethod: provider,
      email: typeof account.email === "string" ? account.email : undefined,
    });
    if (session.pubkey !== account.pubkey)
      throw new Error("Invalid sign-in identity.");
    return session;
  } finally {
    active = false;
  }
}
