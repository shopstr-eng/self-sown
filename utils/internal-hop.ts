import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextApiRequest } from "next";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const HOP_HEADER = "x-ss-internal-hop";
const MAX_AGE_MS = 60_000;

function hopSecret(): string {
  return (
    process.env.INTERNAL_HOP_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.FLOW_PROCESSOR_SECRET ||
    ""
  );
}

function sign(timestamp: string, secret: string): string {
  return createHmac("sha256", secret).update(timestamp).digest("hex");
}

export function internalHopHeaders(): Record<string, string> {
  if (!process.env.VERCEL) return {};
  const secret = hopSecret();
  if (!secret) return {};
  const timestamp = String(Date.now());
  return { [HOP_HEADER]: `${timestamp}.${sign(timestamp, secret)}` };
}

export function isTrustedInternalRequest(req: NextApiRequest): boolean {
  const remote = req.socket?.remoteAddress ?? "";
  if (LOOPBACK.has(remote)) return true;
  if (!process.env.VERCEL) return false;

  const secret = hopSecret();
  const raw = req.headers[HOP_HEADER];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!secret || !value) return false;
  const [timestamp, digest] = value.split(".");
  if (!timestamp || !digest || !/^[0-9]+$/.test(timestamp)) return false;
  if (Math.abs(Date.now() - Number(timestamp)) > MAX_AGE_MS) return false;
  const expected = sign(timestamp, secret);
  const left = Buffer.from(digest);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}
