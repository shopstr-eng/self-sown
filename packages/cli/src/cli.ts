/**
 * selfsown — terminal client for the Self-Sown marketplace.
 *
 * Audience model: catalog endpoints are public; checkout endpoints take a
 * Bearer API key. Any agent can mint a FREE shopping key via `onboard`
 * (no membership required). Calendar management accepts seller keys.
 *
 * Zero runtime dependencies; Node >= 18 (global fetch). All logic is
 * exported for tests — the published bin (bin/selfsown.js) is a thin shim
 * that calls main(). Kept in one module so the compiled dist/ output has no
 * relative imports to resolve under Node ESM.
 */

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const CLI_VERSION = "0.3.0";

const DEFAULT_BASE_URL = "https://self-sown.com";
const API_KEY_ENV = "SELF_SOWN_API_KEY";
const BASE_URL_ENV = "SELF_SOWN_BASE_URL";
const CONFIG_FILE = join(".config", "selfsown", "config.json");

const USAGE = `selfsown — shop the Self-Sown marketplace from a terminal

Usage:
  selfsown onboard --name <agent-name> [--save]
  selfsown login [--scope "buyer:read buyer:checkout"] [--save]
  selfsown search <query> [--category c] [--seller pubkey] [--availability in_stock] [--location loc] [--limit n] [--offset n] [--cursor value]
  selfsown product <product-id>
  selfsown product --slug <slug> --pubkey <seller-pubkey>
  selfsown checkout create --product <id> [--quantity n] [--email e] [--payment-method m]
      [--variant id] [--size s] [--volume v] [--weight w] [--bulk-units u]
      [--discount-code code] [--mint-url url] [--cashu-token token]
      [--fiat-method m] [--subscription-frequency f] [--shipping-address '{"zip":"..."}']
  selfsown checkout list [--limit n] [--offset n] [--cursor value]
  selfsown checkout status <session-id>
  selfsown checkout complete <session-id>
  selfsown calendar <list|code|book|manage|change|cancel|rsvp|dashboard|preview|save|publish|cancelBooking> --seller <hex> [--input <json-file or ->]
  selfsown checkout retry <session-id> [--input file|-]
  selfsown tools [name] [--public]    List tools or inspect live parameters
  selfsown call <name> [--input file|-] [--public]    Run an MCP tool
  selfsown map search [--location place] [--lat n] [--lng n] [--dist 10|25|50|100]
      [--q text] [--product dairy,eggs] [--raw-milk] [--regen] [--selfsown]
      [--limit n] [--cursor value] [--json]
  selfsown pricing [--json]
  selfsown fees --monthly-sales n --orders n --aov n [--platform id] [--json]
  selfsown version

Global flags:
  --base-url <url>   API base (env ${BASE_URL_ENV}, default ${DEFAULT_BASE_URL})
  --api-key <key>    Bearer key (env ${API_KEY_ENV}, or ~/${CONFIG_FILE})
  --raw              Compact single-line JSON output
  --help             Show this help

Catalog commands are public. Checkout commands need a key — onboard mints a
free shopping key for any agent, no membership required. Calendar management requires a full seller key. Use tools and call for listings, storefront settings, orders and messages.
Use --public to ignore credentials. Signatures and payment approvals still apply.
Map, pricing and fees print a readable summary by default; pass --json for JSON.
Other commands print JSON on stdout. Errors are JSON on stderr, exit 1 (2 for usage).`;

export class CliError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly retryAfterSeconds?: number;
  readonly usage: boolean;

  constructor(
    message: string,
    options: {
      status?: number;
      code?: string;
      retryAfterSeconds?: number;
      usage?: boolean;
    } = {}
  ) {
    super(message);
    this.name = "CliError";
    this.status = options.status;
    this.code = options.code;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.usage = options.usage ?? false;
  }
}

/** Injectable seams so tests never touch the network, env, or disk. */
export interface CliIo {
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  homeDir?: string;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
  readConfig?: (path: string) => string | undefined;
  writeConfig?: (path: string, contents: string) => void;
}

export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | true>;
}

/** Flags that never take a value — they must not swallow the next token. */
const BOOLEAN_FLAGS: ReadonlySet<string> = new Set([
  "public",
  "save",
  "raw",
  "help",
  "version",
  "json",
  "raw-milk",
  "regen",
  "selfsown",
]);

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === undefined) continue;
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
        continue;
      }
      const name = token.slice(2);
      if (BOOLEAN_FLAGS.has(name)) {
        flags[name] = true;
        continue;
      }
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[name] = next;
        i += 1;
      } else {
        flags[name] = true;
      }
      continue;
    }
    positionals.push(token);
  }
  return { positionals, flags };
}

/**
 * Every non-boolean flag must carry a value — a bare `--quantity` is a usage
 * error, never a silent server default.
 */
function assertFlagValues(flags: Record<string, string | true>): void {
  for (const [name, value] of Object.entries(flags)) {
    if (value === true && !BOOLEAN_FLAGS.has(name)) {
      throw new CliError(`--${name} expects a value`, { usage: true });
    }
  }
}

function stringFlag(
  flags: Record<string, string | true>,
  name: string
): string | undefined {
  const value = flags[name];
  return typeof value === "string" ? value : undefined;
}

function hasFlag(flags: Record<string, string | true>, name: string): boolean {
  return flags[name] !== undefined;
}

/** Number("") === 0, so a blank flag must never silently become a number. */
function intFlag(
  flags: Record<string, string | true>,
  name: string,
  min: number,
  max: number = Number.MAX_SAFE_INTEGER
): number | undefined {
  const raw = stringFlag(flags, name);
  if (raw === undefined) return undefined;
  if (raw.trim() === "") {
    throw new CliError(`--${name} expects an integer`, { usage: true });
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new CliError(
      `--${name} expects an integer between ${min} and ${max}, got "${raw}"`,
      { usage: true }
    );
  }
  return value;
}

function validateBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//.test(trimmed)) {
    throw new CliError(
      `base URL must start with http:// or https:// (got "${raw}")`,
      { usage: true }
    );
  }
  return trimmed;
}

function defaultReadConfig(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

function defaultWriteConfig(path: string, contents: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents, { mode: 0o600 });
  // writeFileSync mode only applies when CREATING the file — an existing
  // permissively readable config would keep its old mode on overwrite.
  chmodSync(path, 0o600);
}

interface CliConnection {
  baseUrl: string;
  apiKey?: string;
}

/**
 * Resolve the base URL and API key together: a key saved by `onboard --save`
 * is bound to the origin that minted it. Using a saved key against a
 * different host requires an explicit --api-key -- never silently send a
 * Bearer token across origins.
 */
function resolveConnection(
  flags: Record<string, string | true>,
  env: Record<string, string | undefined>,
  configPath: string,
  readConfig: (path: string) => string | undefined
): CliConnection {
  const explicitBase = stringFlag(flags, "base-url") ?? env[BASE_URL_ENV];
  const directKey = stringFlag(flags, "api-key") ?? env[API_KEY_ENV];
  if (directKey !== undefined && directKey.trim() !== "") {
    if (
      !hasFlag(flags, "api-key") &&
      validateBaseUrl(explicitBase ?? DEFAULT_BASE_URL) !==
        validateBaseUrl(env[BASE_URL_ENV] ?? DEFAULT_BASE_URL)
    )
      throw new CliError(
        "Environment key does not match this --base-url. Set SELF_SOWN_BASE_URL for this credential.",
        { usage: true }
      );
    return {
      baseUrl: validateBaseUrl(explicitBase ?? DEFAULT_BASE_URL),
      apiKey: directKey.trim(),
    };
  }
  const raw = readConfig(configPath);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as {
        apiKey?: unknown;
        baseUrl?: unknown;
      };
      if (typeof parsed.apiKey === "string" && parsed.apiKey.trim() !== "") {
        const savedBase =
          typeof parsed.baseUrl === "string" && parsed.baseUrl.trim() !== ""
            ? parsed.baseUrl
            : DEFAULT_BASE_URL;
        if (
          explicitBase !== undefined &&
          validateBaseUrl(explicitBase) !== validateBaseUrl(savedBase)
        ) {
          throw new CliError(
            `the saved key is bound to ${savedBase}; pass --api-key explicitly to use a different host`,
            { usage: true }
          );
        }
        return { baseUrl: validateBaseUrl(savedBase), apiKey: parsed.apiKey };
      }
    } catch (error) {
      if (error instanceof CliError) throw error;
      // Corrupt config: fall through to defaults without a key.
    }
  }
  return { baseUrl: validateBaseUrl(explicitBase ?? DEFAULT_BASE_URL) };
}

interface ApiRequestOptions {
  method: "GET" | "POST";
  url: string;
  apiKey?: string;
  body?: Record<string, unknown>;
}

async function apiRequest(
  fetchImpl: typeof fetch,
  request: ApiRequestOptions
): Promise<unknown> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (request.apiKey) headers.Authorization = `Bearer ${request.apiKey}`;
  if (request.body) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetchImpl(request.url, {
      redirect: "error",
      method: request.method,
      headers,
      body: request.body ? JSON.stringify(request.body) : undefined,
    });
  } catch (error) {
    throw new CliError(
      `network error: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  const text = await response.text();
  let parsed: unknown;
  if (text.trim() !== "") {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }

  if (!response.ok) {
    const obj = (parsed && typeof parsed === "object" ? parsed : {}) as Record<
      string,
      unknown
    >;
    const message =
      typeof obj.error === "string"
        ? obj.error
        : typeof obj.message === "string"
          ? obj.message
          : `HTTP ${response.status}`;
    let retryAfterSeconds: number | undefined;
    if (typeof obj.retryAfterSeconds === "number") {
      retryAfterSeconds = obj.retryAfterSeconds;
    } else {
      const retryHeader = response.headers.get("retry-after");
      if (retryHeader) {
        const parsedHeader = Number(retryHeader);
        if (Number.isFinite(parsedHeader)) retryAfterSeconds = parsedHeader;
      }
    }
    throw new CliError(message, {
      status: response.status,
      code: typeof obj.code === "string" ? obj.code : undefined,
      retryAfterSeconds,
    });
  }
  return parsed ?? {};
}

interface CommandContext {
  fetchImpl: typeof fetch;
  baseUrl: string;
  apiKey?: string;
  configPath: string;
  err: (text: string) => void;
  writeConfig: (path: string, contents: string) => void;
}

function requireApiKey(ctx: CommandContext): string {
  if (!ctx.apiKey) {
    throw new CliError(
      "this command needs an API key. Mint a free shopping key: " +
        "selfsown onboard --name <name> --save (or set " +
        API_KEY_ENV +
        ")",
      { usage: true }
    );
  }
  return ctx.apiKey;
}

async function runLogin(
  ctx: CommandContext,
  flags: Record<string, string | true>
): Promise<unknown> {
  const scope =
    stringFlag(flags, "scope") ?? "buyer:read buyer:checkout offline_access";
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const port = 53682;
  const redirectUri = `http://127.0.0.1:${port}/callback`;

  const registerRes = await ctx.fetchImpl(
    `${ctx.baseUrl}/api/oauth2/register`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Self-sown CLI",
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        token_endpoint_auth_method: "none",
        application_type: "native",
      }),
    }
  );
  const registered = (await registerRes.json()) as {
    client_id?: string;
    error?: string;
  };
  if (!registerRes.ok || !registered.client_id) {
    throw new CliError(registered.error || "Client registration failed");
  }

  const resource = `${ctx.baseUrl.replace(/\/+$/, "")}/api/mcp`;
  const authorize = new URL(`${ctx.baseUrl}/oauth/authorize`);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", registered.client_id);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "S256");
  authorize.searchParams.set("scope", scope);
  authorize.searchParams.set("resource", resource);
  authorize.searchParams.set("state", randomBytes(8).toString("hex"));

  ctx.err(`Open this URL to sign in:\n${authorize.toString()}\n`);

  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url || "/", redirectUri);
      const nextCode = url.searchParams.get("code");
      const error = url.searchParams.get("error");
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end(
        nextCode
          ? "Self-sown CLI login complete. You can close this window."
          : `Login failed: ${error || "missing code"}`
      );
      server.close();
      if (nextCode) resolve(nextCode);
      else reject(new CliError(error || "Authorization failed"));
    });
    server.listen(port, "127.0.0.1");
    setTimeout(
      () => {
        server.close();
        reject(new CliError("Login timed out"));
      },
      5 * 60 * 1000
    );
  });

  const tokenRes = await ctx.fetchImpl(`${ctx.baseUrl}/api/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: registered.client_id,
      code_verifier: verifier,
      resource,
    }),
  });
  const tokens = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    error?: string;
  };
  if (!tokenRes.ok || !tokens.access_token) {
    throw new CliError(tokens.error || "Token exchange failed");
  }

  if (hasFlag(flags, "save")) {
    ctx.writeConfig(
      ctx.configPath,
      JSON.stringify(
        {
          baseUrl: ctx.baseUrl,
          apiKey: tokens.access_token,
          refreshToken: tokens.refresh_token,
          clientId: registered.client_id,
        },
        null,
        2
      )
    );
  }

  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    saved: hasFlag(flags, "save"),
  };
}

async function runOnboard(
  ctx: CommandContext,
  flags: Record<string, string | true>
): Promise<unknown> {
  const name = stringFlag(flags, "name")?.trim();
  if (!name) {
    throw new CliError("onboard requires --name <agent-or-app-name>", {
      usage: true,
    });
  }
  const result = await apiRequest(ctx.fetchImpl, {
    method: "POST",
    url: `${ctx.baseUrl}/api/mcp/onboard`,
    body: { name, audience: "shopping" },
  });

  if (hasFlag(flags, "save")) {
    const apiKey = (result as { apiKey?: unknown }).apiKey;
    if (typeof apiKey !== "string" || apiKey === "") {
      throw new CliError("server response did not include an apiKey to save");
    }
    ctx.writeConfig(
      ctx.configPath,
      JSON.stringify({ apiKey, baseUrl: ctx.baseUrl }, null, 2)
    );
    ctx.err(`saved API key to ${ctx.configPath} (mode 600)`);
  }

  const nsec = (result as { nsec?: unknown }).nsec;
  if (typeof nsec === "string" && nsec !== "") {
    ctx.err(
      "the response includes a one-time Nostr secret key (nsec) — store it somewhere safe; it will not be shown again"
    );
  }
  return result;
}

function wantsJson(flags: Record<string, string | true>): boolean {
  return hasFlag(flags, "json") || hasFlag(flags, "raw");
}

function formatMapResult(result: unknown): string {
  const body = result as {
    total?: number;
    mapUrl?: string;
    listings?: Array<{
      name?: string;
      city?: string | null;
      region?: string | null;
      distanceMiles?: number | null;
      products?: string[];
      farmUrl?: string;
    }>;
  };
  const lines = [`${body.total ?? 0} farms`];
  if (body.mapUrl) lines.push(body.mapUrl);
  for (const listing of body.listings ?? []) {
    const town = [listing.city, listing.region].filter(Boolean).join(", ");
    const distance =
      listing.distanceMiles === null || listing.distanceMiles === undefined
        ? ""
        : ` · ${listing.distanceMiles.toFixed(1)} mi`;
    lines.push(
      `${listing.name ?? "Farm"} — ${town || "location not listed"}${distance}`
    );
    const products = (listing.products ?? []).join(", ");
    if (products) lines.push(`  ${products}`);
    if (listing.farmUrl) lines.push(`  ${listing.farmUrl}`);
  }
  return lines.join("\n");
}

function formatPricing(result: unknown): string {
  const body = result as {
    lastUpdated?: string;
    calculatorUrl?: string;
    plans?: Array<{ name?: string; priceCents?: number; billing?: string }>;
  };
  const lines = [
    `Self-sown pricing (checked ${body.lastUpdated ?? "unknown"})`,
  ];
  for (const plan of body.plans ?? []) {
    const dollars =
      typeof plan.priceCents === "number" ? plan.priceCents / 100 : 0;
    lines.push(`  ${plan.name}: $${dollars} ${plan.billing ?? ""}`.trim());
  }
  if (body.calculatorUrl) lines.push(body.calculatorUrl);
  return lines.join("\n");
}

function formatFees(result: unknown): string {
  const body = result as {
    calculatorUrl?: string;
    selfSown?: Array<{
      name?: string;
      monthly?: { sellerTotalCents?: number | null };
    }>;
    currentPlatform?: {
      name?: string;
      monthly?: { sellerTotalCents?: number | null };
    } | null;
  };
  const lines = ["Fee estimate"];
  for (const plan of body.selfSown ?? []) {
    const cents = plan.monthly?.sellerTotalCents;
    const total =
      typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "unknown";
    lines.push(`  ${plan.name}: ${total} seller total / month`);
  }
  if (body.currentPlatform?.name) {
    const cents = body.currentPlatform.monthly?.sellerTotalCents;
    const total =
      typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "unknown";
    lines.push(`  Current ${body.currentPlatform.name}: ${total} / month`);
  }
  if (body.calculatorUrl) lines.push(body.calculatorUrl);
  return lines.join("\n");
}

async function runMapSearch(
  ctx: CommandContext,
  flags: Record<string, string | true>
): Promise<unknown> {
  const params = new URLSearchParams();
  const q = stringFlag(flags, "q") ?? stringFlag(flags, "query");
  if (q) params.set("q", q);
  const product = stringFlag(flags, "product");
  if (product) params.set("product", product);
  if (hasFlag(flags, "raw-milk")) params.set("raw", "1");
  if (hasFlag(flags, "regen")) params.set("regen", "1");
  if (hasFlag(flags, "selfsown")) params.set("selfsown", "1");
  const limit = stringFlag(flags, "limit");
  if (limit) params.set("limit", limit);
  const cursor = stringFlag(flags, "cursor");
  if (cursor) params.set("cursor", cursor);

  let lat = stringFlag(flags, "lat");
  let lng = stringFlag(flags, "lng");
  const location = stringFlag(flags, "location");
  if ((!lat || !lng) && location) {
    const pair = location.split(",").map((part) => part.trim());
    if (
      pair.length === 2 &&
      pair.every((part) => part !== "" && Number.isFinite(Number(part)))
    ) {
      lat = pair[0];
      lng = pair[1];
    } else {
      const geocoded = (await apiRequest(ctx.fetchImpl, {
        method: "GET",
        url: `${ctx.baseUrl}/api/map/geocode?q=${encodeURIComponent(location)}`,
      })) as { result?: { lat?: number; lng?: number } };
      if (
        typeof geocoded.result?.lat !== "number" ||
        typeof geocoded.result?.lng !== "number"
      ) {
        throw new CliError("We couldn't find that place.");
      }
      lat = String(geocoded.result.lat);
      lng = String(geocoded.result.lng);
    }
  }
  if (lat && lng) {
    params.set("near", `${lat},${lng}`);
    params.set(
      "dist",
      stringFlag(flags, "dist") ?? stringFlag(flags, "radius") ?? "25"
    );
  } else if (stringFlag(flags, "dist") || stringFlag(flags, "radius")) {
    throw new CliError("--dist needs --location or --lat and --lng", {
      usage: true,
    });
  }

  const query = params.toString();
  const result = (await apiRequest(ctx.fetchImpl, {
    method: "GET",
    url: `${ctx.baseUrl}/api/map/listings${query ? `?${query}` : ""}`,
  })) as {
    listings?: Array<Record<string, unknown>>;
    total?: number;
    nextCursor?: string | null;
  };
  const listings = (result.listings ?? []).map((listing) => ({
    ...listing,
    farmUrl:
      typeof listing.slug === "string"
        ? `${ctx.baseUrl}/farms/${listing.slug}`
        : undefined,
  }));
  const mapParams = new URLSearchParams(params);
  mapParams.delete("limit");
  mapParams.delete("cursor");
  const mapQuery = mapParams.toString();
  return {
    ...result,
    listings,
    mapUrl: `${ctx.baseUrl}/farms${mapQuery ? `?${mapQuery}` : ""}`,
  };
}

async function runSearch(
  ctx: CommandContext,
  positionals: string[],
  flags: Record<string, string | true>
): Promise<unknown> {
  const query = positionals.slice(1).join(" ").trim();
  if (!query) {
    throw new CliError("search requires a query: selfsown search <query>", {
      usage: true,
    });
  }
  const params = new URLSearchParams();
  params.set("q", query);
  for (const flag of [
    "category",
    "seller",
    "availability",
    "location",
    "cursor",
  ]) {
    const value = stringFlag(flags, flag);
    if (value) params.set(flag, value);
  }
  const limit = intFlag(flags, "limit", 1);
  if (limit !== undefined) params.set("limit", String(limit));
  const offset = intFlag(flags, "offset", 0);
  if (offset !== undefined) params.set("offset", String(offset));
  return apiRequest(ctx.fetchImpl, {
    method: "GET",
    url: `${ctx.baseUrl}/api/ucp/catalog/search?${params.toString()}`,
  });
}

async function runProduct(
  ctx: CommandContext,
  positionals: string[],
  flags: Record<string, string | true>
): Promise<unknown> {
  const params = new URLSearchParams();
  const id = positionals[1] ?? stringFlag(flags, "id");
  if (id) {
    params.set("id", id);
  } else {
    const slug = stringFlag(flags, "slug");
    const pubkey = stringFlag(flags, "pubkey") ?? stringFlag(flags, "seller");
    if (slug && pubkey) {
      params.set("slug", slug);
      params.set("pubkey", pubkey);
    } else {
      throw new CliError(
        "product requires an id (selfsown product <id>) or --slug <slug> --pubkey <seller-pubkey>",
        { usage: true }
      );
    }
  }
  return apiRequest(ctx.fetchImpl, {
    method: "GET",
    url: `${ctx.baseUrl}/api/ucp/catalog/lookup?${params.toString()}`,
  });
}

const CHECKOUT_FLAG_MAP: ReadonlyArray<readonly [string, string]> = [
  ["variant", "variantId"],
  ["email", "buyerEmail"],
  ["size", "selectedSize"],
  ["volume", "selectedVolume"],
  ["weight", "selectedWeight"],
  ["discount-code", "discountCode"],
  ["payment-method", "paymentMethod"],
  ["mint-url", "mintUrl"],
  ["cashu-token", "cashuToken"],
  ["fiat-method", "fiatMethod"],
  ["subscription-frequency", "subscriptionFrequency"],
];

async function runCheckout(
  ctx: CommandContext,
  positionals: string[],
  flags: Record<string, string | true>
): Promise<unknown> {
  const subcommand = positionals[1];
  const apiKey = requireApiKey(ctx);

  switch (subcommand) {
    case "create": {
      const productId =
        stringFlag(flags, "product") ??
        stringFlag(flags, "product-id") ??
        positionals[2];
      if (!productId) {
        throw new CliError("checkout create requires --product <product-id>", {
          usage: true,
        });
      }
      const body: Record<string, unknown> = { productId };
      const quantity = intFlag(flags, "quantity", 1);
      if (quantity !== undefined) body.quantity = quantity;
      // Bulk tiers key off numeric values server-side, so this one must be a
      // number in the JSON body, not a string like the other option fields.
      const bulkUnits = intFlag(flags, "bulk-units", 1, 100000);
      if (bulkUnits !== undefined) body.selectedBulkUnits = bulkUnits;
      for (const [flag, field] of CHECKOUT_FLAG_MAP) {
        const value = stringFlag(flags, flag);
        if (value) body[field] = value;
      }
      const shippingAddress = stringFlag(flags, "shipping-address");
      if (shippingAddress !== undefined) {
        try {
          body.shippingAddress = JSON.parse(shippingAddress);
        } catch {
          throw new CliError("--shipping-address must be valid JSON", {
            usage: true,
          });
        }
      }
      return apiRequest(ctx.fetchImpl, {
        method: "POST",
        url: `${ctx.baseUrl}/api/ucp/checkout/sessions`,
        apiKey,
        body,
      });
    }
    case "list": {
      const params = new URLSearchParams();
      const limit = intFlag(flags, "limit", 1);
      if (limit !== undefined) params.set("limit", String(limit));
      const offset = intFlag(flags, "offset", 0);
      if (offset !== undefined) params.set("offset", String(offset));
      const cursor = stringFlag(flags, "cursor");
      if (cursor) params.set("cursor", cursor);
      const query = params.toString();
      return apiRequest(ctx.fetchImpl, {
        method: "GET",
        url: `${ctx.baseUrl}/api/ucp/checkout/sessions${query ? `?${query}` : ""}`,
        apiKey,
      });
    }
    case "status": {
      const sessionId = positionals[2];
      if (!sessionId) {
        throw new CliError("checkout status requires a session id", {
          usage: true,
        });
      }
      return apiRequest(ctx.fetchImpl, {
        method: "GET",
        url: `${ctx.baseUrl}/api/ucp/checkout/sessions/${encodeURIComponent(sessionId)}`,
        apiKey,
      });
    }
    case "retry": {
      const id = positionals[2];
      if (!id || !/^[-a-zA-Z0-9_]+$/.test(id))
        throw new CliError("checkout retry requires a session id", {
          usage: true,
        });
      return apiRequest(ctx.fetchImpl, {
        method: "POST",
        url: `${ctx.baseUrl}/api/ucp/checkout/sessions/${id}/retry`,
        apiKey,
        body: readInput(flags),
      });
    }
    case "complete": {
      const sessionId = positionals[2];
      if (!sessionId) {
        throw new CliError("checkout complete requires a session id", {
          usage: true,
        });
      }
      return apiRequest(ctx.fetchImpl, {
        method: "POST",
        url: `${ctx.baseUrl}/api/ucp/checkout/sessions/${encodeURIComponent(sessionId)}/complete`,
        apiKey,
      });
    }
    default:
      throw new CliError(
        `unknown checkout subcommand "${subcommand ?? ""}" — expected create, list, status, retry, or complete`,
        { usage: true }
      );
  }
}

function readInput(flags: ParsedArgs["flags"]): Record<string, unknown> {
  const file = stringFlag(flags, "input");
  if (file === undefined) return {};
  try {
    const obj = JSON.parse(readFileSync(file === "-" ? 0 : file, "utf8"));
    if (obj && typeof obj === "object" && !Array.isArray(obj)) return obj;
  } catch {
    /* Don't echo private input. */
  }
  throw new CliError("Expected a JSON object from --input file or stdin", {
    usage: true,
  });
}

// Self-sown's Streamable HTTP endpoint negotiates JSON responses. Keep one
// session for discovery + invocation and never replay a call on expiry.
async function runTool(
  ctx: CommandContext,
  positionals: string[],
  flags: ParsedArgs["flags"]
) {
  const [cmd, name] = positionals;
  if (
    (cmd === "call" && !name) ||
    positionals.length > 2 ||
    Object.keys(flags).some(
      (k) =>
        ![
          "api-key",
          "base-url",
          "public",
          "raw",
          ...(cmd === "call" ? ["input"] : []),
        ].includes(k)
    )
  )
    throw new CliError("Use tools [name] or call <name> [--input file|-]", {
      usage: true,
    });
  const args = readInput(flags);
  return invokeMcpTool(ctx, name, args, cmd === "tools");
}

async function invokeMcpTool(
  ctx: CommandContext,
  name: string | undefined,
  args: Record<string, unknown>,
  describeOnly = false
) {
  const headers: Record<string, string> = {
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
  };
  if (ctx.apiKey) headers.Authorization = `Bearer ${ctx.apiKey}`;
  const url = ctx.baseUrl + "/api/mcp";
  let sequence = 0;
  async function rpc(method: string, params: Record<string, unknown> = {}) {
    const notification = method === "notifications/initialized";
    const id = notification ? undefined : ++sequence;
    const res = await ctx.fetchImpl(url, {
      method: "POST",
      redirect: "error",
      headers: { ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    if (!res.ok)
      throw new CliError(`MCP ${method} returned HTTP ${res.status}`, {
        status: res.status,
        retryAfterSeconds: Number(res.headers.get("retry-after")) || undefined,
      });
    if (notification) return;
    const data = await res.text().then((text) => {
      try {
        return JSON.parse(text);
      } catch {
        throw new CliError("Invalid MCP JSON");
      }
    });
    if (data.error)
      throw new CliError(data.error.message || "MCP request failed", {
        code: String(data.error.code),
      });
    if (data.id !== id || !data.result)
      throw new CliError("Invalid MCP response");
    if (method === "initialize") {
      const session = res.headers.get("mcp-session-id");
      if (!session) throw new CliError("Missing MCP session");
      headers["Mcp-Session-Id"] = session;
      headers["MCP-Protocol-Version"] = data.result.protocolVersion;
    }
    return data.result;
  }
  try {
    await rpc("initialize", {
      protocolVersion: "2025-06-18",
      clientInfo: { name: "selfsown", version: CLI_VERSION },
      capabilities: {},
    });
    await rpc("notifications/initialized");
    const tools = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await rpc("tools/list", { cursor });
      tools.push(...page.tools);
      cursor = page.nextCursor;
      if (cursor) {
        if (seen.has(cursor)) throw new CliError("Repeated discovery cursor");
        seen.add(cursor);
      }
    } while (cursor);
    if (!name)
      return tools.map(({ name, description }) => ({ name, description }));
    const tool = tools.find((t) => t.name === name);
    if (!tool)
      throw new CliError(
        "Unknown or unavailable tool for this credential. Run selfsown tools.",
        { code: "TOOL_UNAVAILABLE" }
      );
    if (describeOnly) return tool;
    for (const k of Object.keys(args))
      if (!Object.hasOwn(tool.inputSchema?.properties ?? {}, k))
        throw new CliError("Unknown parameter. Check selfsown tools " + name, {
          usage: true,
        });
    const result = await rpc("tools/call", { name, arguments: args });
    if (result.isError)
      throw new CliError(result.content?.[0]?.text || "MCP tool failed", {
        code: "TOOL_ERROR",
      });
    if (result.structuredContent !== undefined) return result.structuredContent;
    if (result.content?.length === 1 && result.content[0].type === "text") {
      try {
        return JSON.parse(result.content[0].text);
      } catch {
        /* Retain non-JSON content blocks. */
      }
    }
    return result;
  } finally {
    if (headers["Mcp-Session-Id"])
      await ctx
        .fetchImpl(url, {
          method: "DELETE",
          headers,
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        })
        .catch(() => {});
  }
}

export async function main(argv: string[], io: CliIo = {}): Promise<number> {
  const out =
    io.stdout ??
    ((text: string) => {
      process.stdout.write(`${text}\n`);
    });
  const err =
    io.stderr ??
    ((text: string) => {
      process.stderr.write(`${text}\n`);
    });
  const env = io.env ?? process.env;
  const fetchImpl = io.fetchImpl ?? fetch;
  const homeDir = io.homeDir ?? homedir();
  const readConfig = io.readConfig ?? defaultReadConfig;
  const writeConfig = io.writeConfig ?? defaultWriteConfig;

  try {
    const { positionals, flags } = parseArgs(argv);
    assertFlagValues(flags);
    const command = positionals[0];

    if (command === undefined || command === "help" || hasFlag(flags, "help")) {
      out(USAGE);
      return 0;
    }
    if (command === "version" || hasFlag(flags, "version")) {
      out(JSON.stringify({ version: CLI_VERSION }));
      return 0;
    }

    if (
      command !== "tools" &&
      command !== "call" &&
      command !== "onboard" &&
      command !== "login" &&
      command !== "search" &&
      command !== "product" &&
      command !== "calendar" &&
      command !== "checkout" &&
      command !== "map" &&
      command !== "pricing" &&
      command !== "fees"
    ) {
      throw new CliError(`unknown command "${command}"`, { usage: true });
    }

    const configPath = join(homeDir, CONFIG_FILE);
    // Public commands never send an API key, so the saved-key origin binding
    // only gates authenticated checkout calls — an existing saved key must
    // not block searching or onboarding against another host.
    const { baseUrl, apiKey }: CliConnection =
      ((command === "tools" || command === "call") &&
        !hasFlag(flags, "public")) ||
      command === "checkout" ||
      (command === "calendar" &&
        ["dashboard", "preview", "save", "publish", "cancelBooking"].includes(
          positionals[1] ?? ""
        ))
        ? resolveConnection(flags, env, configPath, readConfig)
        : {
            baseUrl: validateBaseUrl(
              stringFlag(flags, "base-url") ??
                env[BASE_URL_ENV] ??
                DEFAULT_BASE_URL
            ),
          };
    let endpoint: URL;
    try {
      endpoint = new URL(baseUrl);
    } catch {
      throw new CliError("Invalid --base-url", { usage: true });
    }
    if (
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash ||
      (endpoint.protocol !== "https:" &&
        !["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname) &&
        (apiKey ||
          command === "onboard" ||
          command === "login" ||
          command === "calendar" ||
          command === "call"))
    )
      throw new CliError(
        "Use HTTPS or local loopback without embedded credentials or query parameters.",
        { usage: true }
      );
    const ctx: CommandContext = {
      fetchImpl,
      baseUrl,
      apiKey,
      configPath,
      err,
      writeConfig,
    };

    let result: unknown;
    switch (command) {
      case "tools":
      case "call":
        result = await runTool(ctx, positionals, flags);
        break;
      case "calendar": {
        const seller = stringFlag(flags, "seller"),
          action = positionals[1];
        if (!action || !seller)
          throw new CliError("calendar requires action and --seller", {
            usage: true,
          });
        const data = readInput(flags);
        result = await apiRequest(fetchImpl, {
          method: "POST",
          url: `${baseUrl}/api/calendar`,
          apiKey,
          body: { input: { ...data, action, seller } },
        });
        break;
      }
      case "onboard":
        result = await runOnboard(ctx, flags);
        break;
      case "login":
        result = await runLogin(ctx, flags);
        break;
      case "search":
        result = await runSearch(ctx, positionals, flags);
        break;
      case "product":
        result = await runProduct(ctx, positionals, flags);
        break;
      case "map": {
        if (positionals[1] && positionals[1] !== "search") {
          throw new CliError("map requires search: selfsown map search", {
            usage: true,
          });
        }
        result = await runMapSearch(ctx, flags);
        break;
      }
      case "pricing":
        result = await invokeMcpTool(
          { ...ctx, apiKey: undefined },
          "get_pricing",
          {}
        );
        break;
      case "fees": {
        const monthlySales = stringFlag(flags, "monthly-sales");
        const orderCount = stringFlag(flags, "orders");
        const averageOrderValue = stringFlag(flags, "aov");
        if (!monthlySales || !orderCount || !averageOrderValue) {
          throw new CliError(
            "fees requires --monthly-sales, --orders and --aov",
            { usage: true }
          );
        }
        result = await invokeMcpTool(
          { ...ctx, apiKey: undefined },
          "estimate_fees",
          {
            monthlySales: Number(monthlySales),
            orderCount: Number(orderCount),
            averageOrderValue: Number(averageOrderValue),
            ...(stringFlag(flags, "platform")
              ? { currentPlatform: stringFlag(flags, "platform") }
              : {}),
          }
        );
        break;
      }
      default:
        result = await runCheckout(ctx, positionals, flags);
        break;
    }

    if (
      (command === "map" || command === "pricing" || command === "fees") &&
      !wantsJson(flags)
    ) {
      out(
        command === "map"
          ? formatMapResult(result)
          : command === "pricing"
            ? formatPricing(result)
            : formatFees(result)
      );
    } else {
      out(JSON.stringify(result, null, hasFlag(flags, "raw") ? 0 : 2));
    }
    return 0;
  } catch (error) {
    if (error instanceof CliError) {
      const payload: Record<string, unknown> = { error: error.message };
      if (error.code !== undefined) payload.code = error.code;
      if (error.status !== undefined) payload.status = error.status;
      if (error.retryAfterSeconds !== undefined) {
        payload.retryAfterSeconds = error.retryAfterSeconds;
      }
      err(JSON.stringify(payload, null, 2));
      return error.usage ? 2 : 1;
    }
    err(
      JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
      })
    );
    return 1;
  }
}
