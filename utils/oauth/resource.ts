import { originFromHostHeader } from "@/utils/site-url";

/** Canonical MCP resource identifier (RFC 8707 / RFC 9728). */
export function mcpResourceFromHost(
  hostHeader: string | string[] | undefined
): string {
  return `${originFromHostHeader(hostHeader)}/api/mcp`;
}

export function mcpProtectedResourceMetadataUrl(
  hostHeader: string | string[] | undefined
): string {
  return `${originFromHostHeader(hostHeader)}/.well-known/oauth-protected-resource/api/mcp`;
}

export function normalizeResourceUri(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.hash || url.username || url.password) return null;
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const path = url.pathname.replace(/\/+$/, "") || "";
    return `${url.protocol}//${url.host}${path}`;
  } catch {
    return null;
  }
}

export function resourceMatchesMcp(
  requested: string | undefined | null,
  hostHeader: string | string[] | undefined
): boolean {
  if (!requested) return false;
  const normalized = normalizeResourceUri(requested);
  if (!normalized) return false;
  const origin = originFromHostHeader(hostHeader);
  const mcp = `${origin}/api/mcp`;
  return normalized === mcp || normalized === origin;
}

export function tokenAudienceAllowsRequest(
  tokenResource: string,
  hostHeader: string | string[] | undefined
): boolean {
  return resourceMatchesMcp(tokenResource, hostHeader);
}
