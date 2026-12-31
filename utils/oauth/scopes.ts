// OAuth scopes for the Self-sown MCP resource. Granular scopes are what the
// consent screen offers; `shopping` and `seller` remain as aliases so existing
// API-key audiences and older clients keep working.

export const OAUTH_SCOPE_BUYER_READ = "buyer:read";
export const OAUTH_SCOPE_BUYER_CHECKOUT = "buyer:checkout";
export const OAUTH_SCOPE_SELLER_READ = "seller:read";
export const OAUTH_SCOPE_SELLER_MANAGE = "seller:manage";
export const OAUTH_SCOPE_SHOPPING = "shopping";
export const OAUTH_SCOPE_SELLER = "seller";
export const OAUTH_SCOPE_OFFLINE = "offline_access";

export const MCP_OAUTH_SCOPES = [
  OAUTH_SCOPE_BUYER_READ,
  OAUTH_SCOPE_BUYER_CHECKOUT,
  OAUTH_SCOPE_SELLER_READ,
  OAUTH_SCOPE_SELLER_MANAGE,
  OAUTH_SCOPE_SHOPPING,
  OAUTH_SCOPE_SELLER,
] as const;

export type McpOAuthScope = (typeof MCP_OAUTH_SCOPES)[number];

export const MCP_OAUTH_SCOPE_DESCRIPTIONS: Record<McpOAuthScope, string> = {
  "buyer:read": "Read your orders, payment methods, and notifications.",
  "buyer:checkout": "Place orders, complete checkout, and verify payments.",
  "seller:read": "Read stall orders, shipping labels, and email analytics.",
  "seller:manage":
    "Manage listings, stall settings, messages, wallet, and other seller tools.",
  shopping: "Buyer access: read orders and check out (alias).",
  seller: "Full seller access, including stall management (alias).",
};

const SCOPE_SET = new Set<string>([...MCP_OAUTH_SCOPES, OAUTH_SCOPE_OFFLINE]);

export function parseScopeString(raw: string | undefined | null): string[] {
  if (!raw || typeof raw !== "string") return [];
  return [
    ...new Set(
      raw
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  ];
}

export function unknownScopes(scopes: string[]): string[] {
  return scopes.filter((scope) => !SCOPE_SET.has(scope));
}

/** Expand aliases and implied narrower scopes. */
export function expandScopes(scopes: string[]): Set<string> {
  const expanded = new Set<string>();
  for (const scope of scopes) {
    if (scope === OAUTH_SCOPE_OFFLINE) {
      expanded.add(scope);
      continue;
    }
    if (scope === OAUTH_SCOPE_SHOPPING) {
      expanded.add(OAUTH_SCOPE_SHOPPING);
      expanded.add(OAUTH_SCOPE_BUYER_READ);
      expanded.add(OAUTH_SCOPE_BUYER_CHECKOUT);
      continue;
    }
    if (scope === OAUTH_SCOPE_SELLER) {
      expanded.add(OAUTH_SCOPE_SELLER);
      expanded.add(OAUTH_SCOPE_SHOPPING);
      expanded.add(OAUTH_SCOPE_BUYER_READ);
      expanded.add(OAUTH_SCOPE_BUYER_CHECKOUT);
      expanded.add(OAUTH_SCOPE_SELLER_READ);
      expanded.add(OAUTH_SCOPE_SELLER_MANAGE);
      continue;
    }
    if (scope === OAUTH_SCOPE_BUYER_CHECKOUT) {
      expanded.add(OAUTH_SCOPE_BUYER_CHECKOUT);
      expanded.add(OAUTH_SCOPE_BUYER_READ);
      continue;
    }
    if (scope === OAUTH_SCOPE_SELLER_READ) {
      expanded.add(OAUTH_SCOPE_SELLER_READ);
      expanded.add(OAUTH_SCOPE_BUYER_READ);
      continue;
    }
    if (scope === OAUTH_SCOPE_SELLER_MANAGE) {
      expanded.add(OAUTH_SCOPE_SELLER_MANAGE);
      expanded.add(OAUTH_SCOPE_SELLER_READ);
      expanded.add(OAUTH_SCOPE_BUYER_READ);
      expanded.add(OAUTH_SCOPE_BUYER_CHECKOUT);
      continue;
    }
    if (SCOPE_SET.has(scope)) expanded.add(scope);
  }
  return expanded;
}

export function defaultScopesForRequest(requested: string[]): string[] {
  const filtered = requested.filter((s) => s !== OAUTH_SCOPE_OFFLINE);
  if (filtered.length === 0) {
    return [OAUTH_SCOPE_BUYER_READ, OAUTH_SCOPE_BUYER_CHECKOUT];
  }
  return filtered;
}

export function scopesToAudience(scopes: string[]): "shopping" | "seller" {
  const expanded = expandScopes(scopes);
  if (
    expanded.has(OAUTH_SCOPE_SELLER) ||
    expanded.has(OAUTH_SCOPE_SELLER_READ) ||
    expanded.has(OAUTH_SCOPE_SELLER_MANAGE)
  ) {
    return "seller";
  }
  return "shopping";
}

export function scopesToPermissions(
  scopes: string[]
): "read" | "read_write" | "full_access" {
  const expanded = expandScopes(scopes);
  if (
    expanded.has(OAUTH_SCOPE_SELLER_MANAGE) ||
    expanded.has(OAUTH_SCOPE_SELLER)
  ) {
    return "full_access";
  }
  if (
    expanded.has(OAUTH_SCOPE_BUYER_CHECKOUT) ||
    expanded.has(OAUTH_SCOPE_SHOPPING) ||
    expanded.has(OAUTH_SCOPE_SELLER_READ)
  ) {
    return "read_write";
  }
  return "read";
}

export function hasBuyerRead(scopes: Iterable<string> | undefined): boolean {
  if (!scopes) return false;
  const expanded = expandScopes([...scopes]);
  return expanded.has(OAUTH_SCOPE_BUYER_READ);
}

export function hasBuyerCheckout(
  scopes: Iterable<string> | undefined
): boolean {
  if (!scopes) return false;
  const expanded = expandScopes([...scopes]);
  return expanded.has(OAUTH_SCOPE_BUYER_CHECKOUT);
}

export function hasSellerRead(scopes: Iterable<string> | undefined): boolean {
  if (!scopes) return false;
  const expanded = expandScopes([...scopes]);
  return expanded.has(OAUTH_SCOPE_SELLER_READ);
}

export function hasSellerManage(scopes: Iterable<string> | undefined): boolean {
  if (!scopes) return false;
  const expanded = expandScopes([...scopes]);
  return expanded.has(OAUTH_SCOPE_SELLER_MANAGE);
}

export function serializeScopes(scopes: Iterable<string>): string {
  return [...new Set(scopes)].sort().join(" ");
}
