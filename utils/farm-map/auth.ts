import type { NextApiRequest, NextApiResponse } from "next";
import type { SellerActionAuthTag } from "@self-sown/nostr";
import { verifyNostrAuth } from "@/utils/stripe/verify-nostr-auth";
import {
  extractSignedEventFromRequest,
  verifySignedHttpRequestProof,
} from "@/utils/nostr/request-auth";

function parseSignedEvent(req: NextApiRequest): unknown {
  if (req.body?.signedEvent) return req.body.signedEvent;
  if (typeof req.query.signedEvent === "string") {
    try {
      return JSON.parse(req.query.signedEvent);
    } catch {
      return null;
    }
  }
  return null;
}

export function requireFarmMapSeller(
  req: NextApiRequest,
  res: NextApiResponse,
  action: SellerActionAuthTag,
  binding: {
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    path: string;
    fields?: Record<string, string>;
  }
): { pubkey: string } | null {
  const headerEvent = extractSignedEventFromRequest(req);
  if (headerEvent) {
    const pubkey =
      typeof req.query.pubkey === "string"
        ? req.query.pubkey
        : typeof req.body?.pubkey === "string"
          ? req.body.pubkey
          : headerEvent.pubkey;
    const proof = verifySignedHttpRequestProof(headerEvent, {
      action,
      method: binding.method,
      path: binding.path,
      pubkey,
      fields: binding.fields,
    });
    if (!proof.ok) {
      res
        .status(proof.status || 401)
        .json({ error: proof.error || "Invalid auth" });
      return null;
    }
    return { pubkey: headerEvent.pubkey };
  }

  const signedEvent = parseSignedEvent(req);
  if (!signedEvent) {
    res.status(401).json({ error: "signedEvent is required" });
    return null;
  }
  const result = verifyNostrAuth(signedEvent, undefined, action, binding);
  if (!result.valid) {
    res.status(401).json({ error: result.error || "Invalid auth" });
    return null;
  }
  return { pubkey: result.pubkey };
}
