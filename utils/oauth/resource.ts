import { originFromHostHeader } from "@/utils/site-url";
import { OPENAI_MCP_PATH } from "@/mcp/openai-profile";

export const MCP_RESOURCE_PATH = "/api/mcp";
export const MCP_RESOURCE_PATHS = [MCP_RESOURCE_PATH, OPENAI_MCP_PATH] as const;

export function mcpResourcePathFromRequestUrl(
  url: string | undefined
): (typeof MCP_RESOURCE_PATHS)[number] {
  const path = (url || "").split("?")[0] ?? "";
  return path === OPENAI_MCP_PATH || path.endsWith(OPENAI_MCP_PATH)
    ? OPENAI_MCP_PATH
    : MCP_RESOURCE_PATH;
}

/** Canonical MCP resource identifier (RFC 8707 / RFC 9728). */
export function mcpResourceFromHost(
  hostHeader: string | string[] | undefined,
  resourcePath: string = MCP_RESOURCE_PATH
): string {
  return `${originFromHostHeader(hostHeader)}${resourcePath}`;
}

export function mcpProtectedResourceMetadataUrl(
  hostHeader: string | string[] | undefined,
  requestUrl?: string
): string {
  const resourcePath = mcpResourcePathFromRequestUrl(requestUrl);
  return `${originFromHostHeader(hostHeader)}/.well-known/oauth-protected-resource${resourcePath}`;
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
  if (normalized === origin) return true;
  return MCP_RESOURCE_PATHS.some((path) => normalized === `${origin}${path}`);
}

export function tokenAudienceAllowsRequest(
  tokenResource: string,
  hostHeader: string | string[] | undefined
): boolean {
  return resourceMatchesMcp(tokenResource, hostHeader);
}
