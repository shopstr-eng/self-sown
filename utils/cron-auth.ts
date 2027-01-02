import { timingSafeEqual } from "node:crypto";
import type { NextApiRequest } from "next";

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function bearerToken(req: NextApiRequest): string {
  const header = req.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || !value.startsWith("Bearer ")) return "";
  return value.slice("Bearer ".length);
}

export function isVercelCronRequest(req: NextApiRequest): boolean {
  const secret = process.env.CRON_SECRET || "";
  if (!secret || req.method !== "GET") return false;
  const token = bearerToken(req);
  return Boolean(token) && safeEqual(token, secret);
}

/**
 * Existing POST callers keep using the job secret. Vercel Cron sends GET
 * with Authorization: Bearer CRON_SECRET.
 */
export function authorizeJobRequest(
  req: NextApiRequest,
  expectedSecret: string | undefined,
  readPostedSecret: () => string
): boolean {
  if (isVercelCronRequest(req)) return true;
  if (!expectedSecret) return false;
  const posted = readPostedSecret();
  return Boolean(posted) && safeEqual(posted, expectedSecret);
}

export function jobRequestAllowedMethod(req: NextApiRequest): boolean {
  if (req.method === "POST") return true;
  return req.method === "GET" && isVercelCronRequest(req);
}

export function postedFlowSecret(req: NextApiRequest): string {
  const header = req.headers["x-flow-processor-secret"];
  const headerValue = Array.isArray(header) ? header[0] : header;
  if (typeof headerValue === "string" && headerValue) return headerValue;
  const bodySecret = req.body?.secret;
  return typeof bodySecret === "string" ? bodySecret : "";
}

export function authorizeFlowJob(req: NextApiRequest): boolean {
  return authorizeJobRequest(req, process.env.FLOW_PROCESSOR_SECRET, () =>
    postedFlowSecret(req)
  );
}
