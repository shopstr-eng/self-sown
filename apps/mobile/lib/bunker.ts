import * as WebBrowser from "expo-web-browser";
import { parseBunkerInput } from "nostr-tools/nip46";
import {
  connectSellerBunker,
  generateSellerNsecCredentials,
  setSellerBunkerAuthHandler,
} from "@self-sown/nostr";
import { DEFAULT_SELLER_RELAYS, type SellerSession } from "@self-sown/domain";

setSellerBunkerAuthHandler((url) => {
  void WebBrowser.openBrowserAsync(url).catch(() => {});
});

export async function signInWithBunker(input: string): Promise<SellerSession> {
  if (!input.startsWith("bunker://") || input.length > 4096) {
    throw new Error("Enter a bunker:// connection URL from your Nostr signer.");
  }
  const pointer = await parseBunkerInput(input);
  if (!pointer) throw new Error("Invalid bunker connection URL.");
  const session: SellerSession = {
    authMethod: "bunker",
    pubkey: pointer.pubkey,
    nsec: "",
    bunker: {
      pubkey: pointer.pubkey,
      relays: pointer.relays,
      ...(pointer.secret ? { secret: pointer.secret } : {}),
      clientNsec: generateSellerNsecCredentials().nsec,
    },
    relays: [...DEFAULT_SELLER_RELAYS],
    writeRelays: [...DEFAULT_SELLER_RELAYS],
    createdAt: Math.floor(Date.now() / 1000),
  };
  const pubkey = await connectSellerBunker(session);
  if (!/^[a-f0-9]{64}$/.test(pubkey))
    throw new Error("The signer returned an invalid public key.");
  return { ...session, pubkey };
}
