import { indexNowKey } from "@/utils/seo/indexnow";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { nip19 } from "nostr-tools";
import { lookupByHost } from "@/utils/storefront/host-cache";
import {
  isSelfHostBlockedPage,
  isSelfHostBlockedApi,
  selfHostStallRewritePath,
} from "@/utils/self-host/routing";
import {
  API_VERSION,
  isApiVersionSupported,
  unsupportedApiVersionBody,
} from "@/utils/api/api-version";
import { SITE_HOST, SITE_URL, LEGACY_SITE_HOST } from "@/utils/site-url";
import { isPlatformHost } from "@/utils/platform-hosts";
import { maintenanceBlock } from "@/utils/maintenance";

// Routes that should NOT be rewritten under /stall/<slug>/ on a custom
// domain — they live at the root of the seller's site (or fall through to
// shared platform infrastructure that just happens to serve the same code).
// Exported for __tests__/proxy-seller-host-parity.test.ts, which asserts the
// custom-domain block and routeSelfHost route every one of these identically.
export const CUSTOM_DOMAIN_PASSTHROUGH_PREFIXES = [
  "/_next/",
  "/static/",
  "/images/",
  "/favicon",
  "/robots.txt",
  "/manifest",
  "/sw.js",
  "/service-worker.js",
];

// Any path ending in a known static-asset extension is served as-is from
// /public on the custom domain. Without this, root-level files like
// `/instagram-icon.png`, `/self-sown-black.png`, `/workbox-*.js`,
// `/currencySelection.json`, uploaded fonts, etc. get rewritten to
// `/stall/<slug>/<file>` and return the storefront HTML instead of the
// real asset.
const STATIC_ASSET_EXT_RE =
  /\.(?:png|jpe?g|gif|svg|ico|webp|avif|bmp|tiff?|css|js|mjs|map|json|txt|xml|webmanifest|woff2?|ttf|otf|eot|mp3|mp4|webm|ogg|wav|pdf)$/i;

// Shared platform routes that render their own standalone pages on a
// custom domain (rather than being absorbed under /stall/<slug>/). The
// listing page already wraps itself in StorefrontThemeWrapper so it
// inherits the seller's theme. Cart, checkout, auth, onboarding and
// account settings render with their own chrome. Exported for the
// custom-domain ⇄ self-host parity test.
export const CUSTOM_DOMAIN_PLATFORM_PASSTHROUGH = [
  "/listing/",
  "/listing",
  "/cart",
  "/order-summary/",
  "/order-summary",
  "/auth/",
  "/auth",
  "/oauth/",
  "/oauth",
  "/authorize",
  "/onboarding",
  // Buyer orders dashboard — reachable on a seller's custom domain so
  // {{review_link}} deep-links from flow emails open the review modal there.
  "/orders/",
  "/orders",
  "/calendar",
  "/settings/",
  "/settings",
];

const CUSTOM_DOMAIN_API_ALLOWLIST = [
  "/api/calendar",
  "/api/storefront/",
  // UCP (Universal Commerce Protocol) public catalog endpoints. On a seller's
  // custom domain these are host-scoped to that seller (resolved + membership-
  // gated server-side from the verified domain), so they must pass the gate.
  // Checkout-session writes live under the same prefix and enforce their own
  // read_write API-key auth inside the handler.
  "/api/ucp/",
  "/api/db/fetch-products",
  "/api/db/fetch-profiles",
  "/api/db/fetch-reviews",
  "/api/db/fetch-communities",
  // Discount code validation + usage tracking. The buyer cart on a custom
  // domain calls these to apply a copy/pasted welcome (or seller-issued)
  // code at checkout. Without them gated in, the proxy returns 403 and the
  // cart surfaces a generic "Failed to validate discount code" error even
  // though the code itself is valid.
  "/api/db/discount-codes",
  "/api/db/discount-code-used",
  // Affiliate validate / click tracking / referral recording. The buyer
  // checkout on a custom domain calls /api/affiliates/validate to apply a
  // code, /api/affiliates/record-click on landing, and
  // /api/affiliates/record-referral after a successful payment. Without
  // these gated in, the proxy returns 403 and affiliate codes silently
  // fail to validate on custom stalls/domains.
  "/api/affiliates/",
  "/api/nostr/",
  "/api/lightning/",
  "/api/cashu/",
  "/api/stripe/",
  "/api/email/",
  // Public, read-only Pro entitlement check. The storefront render layer
  // (StorefrontLayout / StorefrontThemeWrapper) calls this to decide whether to
  // serve the seller's premium design (custom colors/fonts/sections). It fails
  // closed, so without this gated in the proxy returns 403, the render layer
  // reads that as "not Pro", and EVERY custom-domain stall reverts to the
  // default Self-sown look even when the seller is fully entitled.
  "/api/pro/status",
  // Storefront AI assistant chat. Buyer/guest mode is unauthenticated (the
  // route enforces the stall's own buyer-visibility toggle + owner Pro gate
  // server-side); the seller mode verifies NIP-98 itself. Without passthrough
  // the proxy would 403 every chat message from a custom-domain storefront.
  "/api/assistant/chat",
  // Session-token mint for the same assistant: one NIP-98 signature buys a
  // short-lived bearer token so the stall owner chatting from their own
  // custom domain isn't prompted per message.
  "/api/assistant/session",
  // Assistant setup (write-enablement status + key provisioning). A seller
  // managing their stall from their own custom domain needs it for the
  // seller assistant's setup card; the route verifies NIP-98 itself.
  "/api/assistant/setup",
  "/api/og-preview",
  // Compressed og:image proxy. DynamicHead points social-card image URLs at
  // this route on the page's canonical origin, so on a seller custom domain
  // the crawler fetches it through that domain — without passthrough the
  // proxy would 403 every custom-domain og:image.
  "/api/og-image",
  "/api/sitemap.xml",
  "/api/auth/",
  "/api/signup",
  "/api/validate-password",
  "/api/validate-password-auth",
  "/api/encryption/",
  "/api/health",
  // Build-version probe for the update-available toast. Read-only, leaks only
  // the build ID (already public in every page's __NEXT_DATA__ + chunk URLs).
  "/api/version",
];

// Canonical platform hosts that should NEVER be treated as a seller's
// custom domain. Uses exact host (and explicit subdomain) matches rather
// than substring tests so legitimate seller domains that happen to contain
// "replit" or "milk.market" as a substring (e.g. `myreplitfarm.com`) are
// still routed correctly.
// --- Content negotiation for LLMs / AI agents --------------------------------
// On the main platform host, the content pages below can be served as
// markdown/JSON/plain-text (via /api/agent-view) when the client asks for a
// non-HTML representation by Accept header or identifies as a known LLM
// crawler. Browsers and SEO/social unfurlers keep getting HTML so OpenGraph
// and SSR behaviour is preserved.
const AGENT_VIEW_PATHS = new Set([
  "/pricing",
  "/research/farm-ecommerce-cost-teardown-2026",
  "/tools/farm-fee-calculator",
  "/",
  "/about",
  "/manifesto",
  "/sprout",
  "/faq",
  "/contact",
  "/vendor-guide",
  "/tap-to-pay",
  "/terms",
  "/privacy",
  "/delete-account",
]);

// The programmatic comparison/guide pages (/vs/*, /alternatives/*, /best/*,
// including each hub index) negotiate per-family so adding a page never
// requires touching this list. Content comes from utils/seo via
// PAGE_CONTENT in utils/geo/page-content.ts.
const AGENT_VIEW_PREFIXES = ["/vs", "/alternatives", "/best"];

function isAgentViewPath(pathname: string): boolean {
  if (AGENT_VIEW_PATHS.has(pathname)) return true;
  return AGENT_VIEW_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

// Per-stall GEO/agent files served dynamically (tailored to the seller) on a
// custom domain instead of falling through to the platform's static /public
// copies. Maps the request path to the stall-agent-view `format` it produces.
// Exported for the custom-domain ⇄ self-host parity test.
export const STALL_GEO_DYNAMIC_FORMAT: Record<string, string> = {
  "/llms.txt": "llms",
  "/agents.txt": "agents",
  "/robots.txt": "robots",
  "/sitemap.xml": "sitemap",
  "/rss.xml": "rss",
  "/feed.xml": "rss",
};

// The platform host serves the same per-stall files at /stall/<slug>/<file>
// (its branch below derives the file list AND format mapping from this table,
// so a new agent file is added in exactly one place). The one DELIBERATE
// exclusion is robots.txt: crawlers only ever read robots.txt from the origin
// root, so a per-stall platform copy would never be fetched (pinned in
// __tests__/proxy-seller-host-parity.test.ts).
const STALL_PLATFORM_FILE_REGEX = new RegExp(
  `^\\/stall\\/([^/]+)\\/(${Object.keys(STALL_GEO_DYNAMIC_FORMAT)
    .filter((p) => p !== "/robots.txt")
    .map((p) => p.slice(1).replace(/\./g, "\\."))
    .join("|")})$`
);

// Per-seller well-known agent surfaces served identically by the
// custom-domain block and routeSelfHost (parity asserted in
// __tests__/proxy-seller-host-parity.test.ts). Add new agent-facing
// well-known routes HERE — both blocks share this table through
// routeSellerWellKnown, so neither block can drift ahead of the other.
// `needsPubkey` routes fall through to the platform's static /public copy
// when no seller pubkey resolved (unconfigured/hidden custom domain, or
// self-host without SS_SELF_HOST_PUBKEY).
export const SELLER_WELL_KNOWN_ROUTES: ReadonlyArray<{
  path: string;
  rewriteTo: string;
  needsPubkey?: boolean;
}> = [
  // NIP-05: per-seller nostr.json so `<username>@<domain>` resolves to the
  // seller's own pubkey. The endpoint re-resolves the seller server-side
  // (verified custom_domains table + membership gate on the platform;
  // self-host config on a single-tenant instance) — never from a
  // caller-supplied header.
  {
    path: "/.well-known/nostr.json",
    rewriteTo: "/api/storefront/nostr-json",
    needsPubkey: true,
  },
  // UCP discovery profile, scoped to this seller. Served even when no slug
  // resolved: the endpoint resolves + membership-gates the seller from the
  // verified domain (x-ss-custom-domain-host) or the self-host env and 404s
  // if none.
  { path: "/.well-known/ucp", rewriteTo: "/api/.well-known/ucp" },
];

function isSellerWellKnownPath(pathname: string): boolean {
  return SELLER_WELL_KNOWN_ROUTES.some((r) => r.path === pathname);
}

const LLM_AGENT_UA =
  /(GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|Claude-Web|anthropic-ai|PerplexityBot|Perplexity|Google-Extended|Applebot-Extended|CCBot|cohere-ai|Bytespider|Amazonbot|Diffbot|YouBot|Meta-ExternalAgent)/i;

const HTML_ONLY_UA =
  /(Googlebot|bingbot|DuckDuckBot|Slurp|Baiduspider|YandexBot|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot|Discordbot|TelegramBot|WhatsApp|Pinterest|redditbot|Embedly|SkypeUriPreview)/i;

function negotiateAgentFormat(
  accept: string,
  userAgent: string
): "md" | "json" | "txt" | null {
  if (HTML_ONLY_UA.test(userAgent)) return null;

  const a = accept.toLowerCase();

  // High-signal explicit machine formats win even when text/html is also
  // present (e.g. "text/markdown, text/html;q=0.9" from agent SDKs). Browsers
  // and social/SEO bots never request markdown or json explicitly, so this is
  // safe for normal navigation and link unfurling.
  if (a.includes("application/json")) return "json";
  if (a.includes("text/markdown") || a.includes("text/x-markdown")) return "md";

  // text/plain is lower-signal, so only honor it when html isn't requested.
  if (!a.includes("text/html") && a.includes("text/plain")) return "txt";

  if (LLM_AGENT_UA.test(userAgent)) return "md";

  return null;
}

// Per-post format negotiation for /blog/<slug>. Adds an explicit `?format=`
// override on top of the Accept/User-Agent negotiation so agents can request
// the llms-style representation (which has no standard Accept media type) and
// any other variant deterministically — e.g. `/blog/<slug>?format=llms`.
// Browsers and SEO/social bots never send `?format=`, so HTML behavior is
// untouched; the override only widens what an explicit agent request can ask
// for (md | json | txt | llms).
export function negotiatePostFormat(
  request: NextRequest,
  accept: string,
  userAgent: string
): "md" | "json" | "txt" | "llms" | null {
  const explicit = request.nextUrl.searchParams.get("format");
  if (
    explicit === "md" ||
    explicit === "json" ||
    explicit === "txt" ||
    explicit === "llms"
  ) {
    // An explicit machine-format request from an HTML-only bot is still served
    // HTML (link unfurlers occasionally append stray query params); honor the
    // override only when the UA isn't a known HTML-only crawler.
    if (HTML_ONLY_UA.test(userAgent)) return null;
    return explicit;
  }
  return negotiateAgentFormat(accept, userAgent);
}

function hostStripPort(host: string): string {
  return host.split(":")[0]?.toLowerCase() ?? "";
}

function customDomainLookupUnavailable(): NextResponse {
  const res = new NextResponse("Storefront temporarily unavailable", {
    status: 503,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
  // Proxy-generated outage response — no limiter ran, so it must not inherit
  // the advisory budget stamp.
  res.headers.set(RL_SKIP_HEADER, "1");
  return res;
}

function isCustomDomain(rawHost: string): boolean {
  const host = hostStripPort(rawHost);
  if (!host) return false;
  return !isPlatformHost(host);
}

// Endpoints that set their OWN accurate, per-request RateLimit headers (via
// applyRateLimit) carry this marker so the advisory wrapper below doesn't add a
// second, duplicate set. The marker is stripped before the response is returned.
const RL_SKIP_HEADER = "x-ss-rl-skip";

// Advisory RateLimit headers for agents/scanners. Real per-IP enforcement lives
// in the API handlers (utils/rate-limit.ts); these inform automated clients of
// the documented budget (agents.txt: 600 req/min per IP on /api/mcp).
//
// The stamp is scoped to exactly the endpoints that enforce that budget:
// /api/mcp and /api/mcp/status both gate on a real 600/60s per-IP limiter
// (applyRateLimit). The /api/mcp/* sibling routes enforce their own, tighter
// budgets (e.g. onboard 10/hour, api-keys 30/min, create-order 60/min,
// verify-payment 120/min, set-nsec 10/hour) and stamp their own accurate
// headers. Any other API or /.well-known route either carries its own
// accurate headers (via applyRateLimit/checkRateLimit, which this wrapper
// never overwrites) or has no such limiter — stamping a constant
// "600 of 600 remaining" on those responses would advertise a budget nothing
// grants or tracks, so they get NO numeric advisory.
//
// Page traffic gets no advisory for the same reason — gated on the route
// actually taken, not on Accept/User-Agent: an LLM crawler whose path has no
// agent-view rewrite (e.g. /listing/<product>) still falls through to the HTML
// page, and no limiter enforces the documented budget there. Agent-negotiated
// page formats never reach this stamp either: every agent-view/stall-agent-view
// rewrite above sets RL_SKIP_HEADER because those API routes enforce their own
// per-agent budget.
function withAdvisoryRateLimitHeaders(
  request: NextRequest,
  res: NextResponse
): NextResponse {
  if (res.headers.get(RL_SKIP_HEADER)) {
    res.headers.delete(RL_SKIP_HEADER);
    return res;
  }
  if (res.headers.has("RateLimit-Limit")) return res;

  const { pathname } = request.nextUrl;
  const enforcesDocumentedBudget =
    pathname === "/api/mcp" ||
    pathname === "/api/mcp/openai" ||
    pathname === "/api/mcp/status";
  if (!enforcesDocumentedBudget) return res;

  res.headers.set("RateLimit-Limit", "600");
  res.headers.set("RateLimit-Remaining", "600");
  res.headers.set("RateLimit-Reset", "60");
  res.headers.set("RateLimit-Policy", '"agent";q=600;w=60');
  res.headers.set("X-RateLimit-Limit", "600");
  res.headers.set("X-RateLimit-Remaining", "600");
  res.headers.set("X-RateLimit-Reset", "60");
  return res;
}

// Internal x-ss-* (and legacy x-mm-*) headers are set authoritatively by this
// proxy on custom-domain/self-host paths and consumed downstream (_app.tsx,
// nostr-json, seller-host, ...). The fallthrough NextResponse.next() paths
// forward request headers unchanged, so strip any inbound copies: a direct
// caller must not be able to forge custom-domain/self-host context.
function stripInternalHeaders(base: Headers): Headers {
  const h = new Headers(base);
  for (const key of [...h.keys()]) {
    if (key.startsWith("x-mm-") || key.startsWith("x-ss-")) h.delete(key);
  }
  return h;
}

// Route a per-seller well-known agent surface (SELLER_WELL_KNOWN_ROUTES).
// Shared by the custom-domain block and routeSelfHost so a new well-known
// route is wired into both blocks at once; returns null when the path isn't
// one of them. A `needsPubkey` route with no resolved seller falls through to
// the platform's static /public copy.
function routeSellerWellKnown(
  request: NextRequest,
  pathname: string,
  pubkey: string | null,
  buildHeaders: () => Headers
): NextResponse | null {
  const route = SELLER_WELL_KNOWN_ROUTES.find((r) => r.path === pathname);
  if (!route) return null;
  if (route.needsPubkey && !pubkey) {
    return NextResponse.next({
      request: { headers: stripInternalHeaders(request.headers) },
    });
  }
  const res = NextResponse.rewrite(new URL(route.rewriteTo, request.url), {
    request: { headers: buildHeaders() },
  });
  res.headers.set(RL_SKIP_HEADER, "1");
  return res;
}

// --- Shared single-seller-host routing core ---------------------------------
// The custom-domain block and routeSelfHost serve the SAME seller surface;
// they differ only in where the seller identity comes from (host lookup vs
// env) and in a few deliberately divergent branches (API gating, self-host
// page hiding, the unconfigured-domain placeholder). Every mirrored branch
// lives in the helpers below so a fix can't land in only one copy — the
// parity suite (__tests__/proxy-seller-host-parity.test.ts) then only has to
// guard the genuinely divergent tails each caller keeps.
interface SellerHostRouting {
  request: NextRequest;
  pathname: string;
  slug: string | null;
  pubkey: string | null;
  buildHeaders: () => Headers;
}

// Static assets (and the shared file/prefix passthroughs) are served as-is
// from /public — EXCEPT the GEO/agent files and per-seller well-known routes,
// which are served dynamically + tailored to the seller by
// routeSellerHostCore (".json"/".txt" match STATIC_ASSET_EXT_RE, so they must
// be excluded here or the platform's static copies would win).
function routeSellerStaticPassthrough(
  request: NextRequest,
  pathname: string
): NextResponse | null {
  const isStallGeoDynamic = pathname in STALL_GEO_DYNAMIC_FORMAT;
  if (
    isStallGeoDynamic ||
    isSellerWellKnownPath(pathname) ||
    !(
      CUSTOM_DOMAIN_PASSTHROUGH_PREFIXES.some((p) => pathname.startsWith(p)) ||
      STATIC_ASSET_EXT_RE.test(pathname)
    )
  ) {
    return null;
  }
  return NextResponse.next({
    request: { headers: stripInternalHeaders(request.headers) },
  });
}

// The ONE stall-agent-view rewrite construction, shared by all three seller
// surfaces: the custom-domain block, routeSelfHost (both via
// routeSellerHostCore), and the platform host's own /stall/<slug> branches.
// slug/format/postSlug → rewrite URL + x-stall-* request headers + Vary +
// RL_SKIP. The caller supplies the base headers (buildHeaders() on a seller
// host, stripInternalHeaders() on the platform host).
function buildStallAgentViewRewrite(
  request: NextRequest,
  baseHeaders: Headers,
  slug: string,
  format: string,
  postSlug?: string
): NextResponse {
  const url = new URL("/api/stall-agent-view", request.url);
  url.searchParams.set("slug", slug);
  url.searchParams.set("format", format);
  if (postSlug) url.searchParams.set("postSlug", postSlug);
  // The standalone runtime runs the proxy TWICE: once for the public path,
  // then again on this rewrite target, where the request host is the internal
  // address and the platform branch's stripInternalHeaders drops all x-ss-*
  // headers (anti-forgery working as designed). Query params survive both
  // passes, so the custom-domain host rides along here as a fallback; the
  // handler still prefers the header when it survives (first-pass runtimes).
  // The value is only used to render origin text in a public, machine-readable
  // file (no canonical is emitted for it) — a forged ?host= changes nothing sensitive.
  const cdHost = baseHeaders.get("x-ss-custom-domain-host");
  if (cdHost) url.searchParams.set("host", cdHost);
  baseHeaders.set("x-stall-slug", slug);
  baseHeaders.set("x-stall-format", format);
  if (postSlug) baseHeaders.set("x-post-slug", postSlug);
  const res = NextResponse.rewrite(url, { request: { headers: baseHeaders } });
  res.headers.set("Vary", "Accept, User-Agent");
  res.headers.set(RL_SKIP_HEADER, "1");
  return res;
}

// The mirrored agent-facing branches: GEO-file dispatch, per-seller
// well-known surfaces, homepage + blog-post content negotiation, and the
// platform-page passthrough. Returns null when nothing matched — the caller
// then runs its own divergent branches (API gating, self-host hiding rules,
// unconfigured-domain fallback) before routeSellerHostStallRewrite.
function routeSellerHostCore(ctx: SellerHostRouting): NextResponse | null {
  const { request, pathname, slug, pubkey, buildHeaders } = ctx;

  const rewriteToStallAgentView = (format: string, postSlug?: string) =>
    buildStallAgentViewRewrite(
      request,
      buildHeaders(),
      slug as string,
      format,
      postSlug
    );

  // Per-stall GEO/agent files (llms.txt, robots.txt, rss.xml, feed.xml),
  // tailored to this seller. If no seller slug resolved (unconfigured/hidden
  // custom domain) fall through to the platform's static /public copies.
  const geoFormat = STALL_GEO_DYNAMIC_FORMAT[pathname];
  if (geoFormat) {
    if (!slug) {
      return NextResponse.next({
        request: { headers: stripInternalHeaders(request.headers) },
      });
    }
    return rewriteToStallAgentView(geoFormat);
  }

  // Per-seller well-known agent surfaces (NIP-05 nostr.json, UCP discovery).
  const wellKnown = routeSellerWellKnown(
    request,
    pathname,
    pubkey,
    buildHeaders
  );
  if (wellKnown) return wellKnown;

  // Content negotiation for the stall homepage: when an LLM/agent asks for a
  // non-HTML representation, serve tailored markdown/JSON/plain-text. Browsers
  // and SEO/social bots keep getting the HTML storefront.
  if (slug && (pathname === "/" || pathname === "")) {
    const format = negotiateAgentFormat(
      request.headers.get("accept") || "",
      request.headers.get("user-agent") || ""
    );
    if (format) return rewriteToStallAgentView(format);
  }

  // Single blog post content negotiation: /blog/<postSlug> served as tailored
  // markdown/JSON/plain-text/llms (incl. the full body) for agents. Browsers
  // and SEO/social bots keep getting the HTML article. Must run before the
  // generic stall rewrite, which would otherwise hand the HTML page to the
  // agent.
  if (slug) {
    const postMatch = pathname.match(/^\/blog\/([^/]+)\/?$/);
    if (postMatch && postMatch[1]) {
      let postSlug = "";
      try {
        postSlug = decodeURIComponent(postMatch[1]);
      } catch {
        postSlug = "";
      }
      if (postSlug) {
        const format = negotiatePostFormat(
          request,
          request.headers.get("accept") || "",
          request.headers.get("user-agent") || ""
        );
        if (format) return rewriteToStallAgentView(format, postSlug);
      }
    }
  }

  // Shared platform routes (listing, cart, checkout, auth, etc.) render
  // their own standalone pages instead of being rewritten under /stall/<slug>/.
  if (
    CUSTOM_DOMAIN_PLATFORM_PASSTHROUGH.some(
      (p) =>
        pathname === p ||
        pathname === p.replace(/\/$/, "") ||
        pathname.startsWith(p.endsWith("/") ? p : p + "/")
    )
  ) {
    return NextResponse.next({ request: { headers: buildHeaders() } });
  }

  return null;
}

// The mirrored tail: stall-prefix idempotency, then root → stall homepage and
// everything else nested under /stall/<slug> so the existing dynamic routes
// ([...stallPath].tsx, /listing/[slug], /cart, /orders) handle SSR. Only
// reachable with a resolved slug — callers handle their no-slug fallback
// first.
function routeSellerHostStallRewrite(
  ctx: SellerHostRouting,
  search: string
): NextResponse {
  const { request, pathname, buildHeaders } = ctx;
  const slug = ctx.slug as string;
  const stallPrefix = `/stall/${slug}`;
  // Idempotent: if the path is already under /stall/<slug>, do nothing.
  if (pathname === stallPrefix || pathname.startsWith(`${stallPrefix}/`)) {
    return NextResponse.next({ request: { headers: buildHeaders() } });
  }
  const rewritePath = selfHostStallRewritePath(pathname, slug);
  return NextResponse.rewrite(new URL(`${rewritePath}${search}`, request.url), {
    request: { headers: buildHeaders() },
  });
}

export async function proxy(request: NextRequest) {
  const res = withAdvisoryRateLimitHeaders(
    request,
    await routeRequest(request)
  );
  // Every API response advertises the served major version. Agents may pin a
  // version with the API-Version request header (unsupported pins fail closed
  // in routeRequest); the contract lives in openapi.json x-versioning-policy.
  if (request.nextUrl.pathname.startsWith("/api/")) {
    res.headers.set("API-Version", API_VERSION);
  }
  return res;
}

async function routeRequest(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hostname = (request.headers.get("host") || "").toLowerCase();

  const blocked = maintenanceBlock(request.method, pathname);
  if (blocked) {
    const res = new NextResponse(blocked.body, {
      status: blocked.status,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "retry-after": "120",
        "cache-control": "no-store",
      },
    });
    res.headers.set(RL_SKIP_HEADER, "1");
    return res;
  }

  // Version pinning: an API-Version request header naming an unsupported
  // major version fails closed with the shared Error contract instead of
  // silently serving a different shape than the agent asked for.
  if (pathname.startsWith("/api/")) {
    const requestedVersion = request.headers.get("api-version");
    if (!isApiVersionSupported(requestedVersion)) {
      return NextResponse.json(
        unsupportedApiVersionBody(requestedVersion as string),
        { status: 400 }
      );
    }
  }

  if (pathname === "/.well-known/agent.json") {
    return NextResponse.rewrite(
      new URL("/api/.well-known/agent.json", request.url),
      { request: { headers: stripInternalHeaders(request.headers) } }
    );
  }

  // Apple Pay domain verification file (Square-connected sellers only —
  // Stripe registers domains via its Payment Method Domain API with no
  // hosted file). The route serves Square's file on self-host instances and
  // verified Square-seller custom domains; everything else 404s.
  if (
    pathname === "/.well-known/apple-developer-merchantid-domain-association"
  ) {
    return NextResponse.rewrite(
      new URL(
        "/api/.well-known/apple-developer-merchantid-domain-association",
        request.url
      ),
      { request: { headers: stripInternalHeaders(request.headers) } }
    );
  }

  // Mobile universal-link / App Link association files (iOS AASA + Android
  // assetlinks). They bind /auth/recover links on the platform host to the
  // seller app so recovery-email taps open the app with the token pre-filled;
  // the routes themselves gate on the platform host and 404 elsewhere.
  if (pathname === "/.well-known/apple-app-site-association") {
    return NextResponse.rewrite(
      new URL("/api/.well-known/apple-app-site-association", request.url),
      { request: { headers: stripInternalHeaders(request.headers) } }
    );
  }
  if (pathname === "/.well-known/assetlinks.json") {
    return NextResponse.rewrite(
      new URL("/api/.well-known/assetlinks.json", request.url),
      { request: { headers: stripInternalHeaders(request.headers) } }
    );
  }

  // Meta Muse MCP connector domain-control challenge. Exact public path is
  // /.well-known/muse-challenge/<token> (no extension). Rewrite before the
  // www→apex redirect so a verification fetch is never bounced, and before
  // self-host / custom-domain stall rewrites that would otherwise swallow
  // the path. Prefix-specific so other /.well-known routes stay untouched.
  const museChallenge = pathname.match(
    /^\/\.well-known\/muse-challenge\/([^/]+)$/
  );
  if (museChallenge) {
    const url = new URL("/api/.well-known/muse-challenge", request.url);
    url.searchParams.set("token", museChallenge[1] ?? "");
    const res = NextResponse.rewrite(url, {
      request: { headers: stripInternalHeaders(request.headers) },
    });
    res.headers.set(RL_SKIP_HEADER, "1");
    return res;
  }

  // Legacy base domain (milk.market): 301 page traffic to the canonical host,
  // preserving path + query so previously-sent email deep links (order
  // confirmations, HMAC-signed review/unsubscribe links with 90-day click
  // TTLs) keep working. Every *.milk.market subdomain redirects too —
  // subdomains were never stall-mapped, they just served the platform app.
  // /api/ and /.well-known/ traffic is NOT redirected: webhook senders
  // (Stripe) treat 3xx as delivery failure, and verification/discovery files
  // must stay reachable on the old domain during the transition window; those
  // paths fall through and are served as platform traffic (LEGACY_SITE_HOST
  // stays a platform host via isPlatformHost).
  // hostStripPort: a port-bearing Host header (milk.market:443) must not
  // bypass the redirect.
  const legacyHost = hostStripPort(hostname);
  if (
    SITE_HOST !== LEGACY_SITE_HOST &&
    (legacyHost === LEGACY_SITE_HOST ||
      legacyHost.endsWith(`.${LEGACY_SITE_HOST}`)) &&
    !pathname.startsWith("/api/") &&
    !pathname.startsWith("/.well-known/")
  ) {
    // Build the destination from the configured canonical origin — not the
    // incoming request URL — so http:// or port-bearing legacy requests still
    // land on the canonical scheme/host/port. Path + query carry over.
    const origin = SITE_URL.includes("://") ? SITE_URL : `https://${SITE_URL}`;
    return NextResponse.redirect(new URL(`${pathname}${search}`, origin), 301);
  }

  // www subdomain of the canonical host: 301 to the apex so anyone typing or
  // linking the www variant lands on the canonical URL. Same hardening as the
  // legacy-domain block above: hostStripPort so a port-bearing Host header
  // (www.<host>:443) can't bypass, and the destination is built from the
  // configured canonical origin — not the incoming request URL — because the
  // internal request scheme is http behind the edge proxy, which would
  // otherwise emit an http:// Location (a scheme-downgrade hop the edge then
  // has to re-upgrade). Path + query carry over.
  if (hostStripPort(hostname) === `www.${SITE_HOST}`) {
    const origin = SITE_URL.includes("://") ? SITE_URL : `https://${SITE_URL}`;
    return NextResponse.redirect(new URL(`${pathname}${search}`, origin), 301);
  }

  // www variant of a SELLER's custom domain: 301 to the bare domain, mirroring
  // the platform www→apex rule above. The www variant is never in the
  // custom-domain lookup table, so without this it falls through to the
  // "Domain Not Configured" placeholder even though the bare domain serves a
  // live storefront.
  //
  // Guarded by the same rules as the stall→custom-domain redirect: the
  // redirect fires only when lookupByHost resolves the BARE host to a slug
  // AND reports its TLS certificate live (tlsActive). The lookup API only
  // resolves verified, non-hidden (non-lapsed) custom domains, and tlsActive
  // mirrors resolveLiveSellerCustomDomainUrl's tls_status==="active" check —
  // DNS verification runs up to ~24h before certificate provisioning finishes,
  // so a verified-only redirect could bounce buyers onto a TLS error. A
  // transient lookup failure returns slug=null (uncached), so this fails open
  // to the existing custom-domain placeholder path instead of redirecting on
  // a guess. A seller who literally registered a www-prefixed domain as its
  // own custom domain is unaffected: that explicit registration wins over the
  // canonicalization (checked below) and the normal branch serves it.
  {
    const bareWww = hostStripPort(hostname);
    if (bareWww.startsWith("www.") && bareWww.length > "www.".length) {
      const bareHost = bareWww.slice("www.".length);
      // Never second-guess platform hosts (www.<platform-suffix> variants);
      // only genuine seller custom domains are eligible for this redirect.
      if (isCustomDomain(bareHost)) {
        // A www-prefixed host can be REGISTERED as its own custom domain —
        // even to a different seller. That explicit registration wins over
        // www→apex canonicalization: only an UNREGISTERED www alias gets
        // redirected. (The lookup caches per host, so the fall-through
        // branch's lookup of the same www host is a cache hit.)
        const wwwSelf = await lookupByHost(request.nextUrl.origin, bareWww);
        if (wwwSelf.unavailable) {
          return customDomainLookupUnavailable();
        }
        if (wwwSelf.slug) {
          // Registered www host — fall through to the normal custom-domain
          // branch, which serves THIS host's storefront.
        } else {
          const wwwResolution = await lookupByHost(
            request.nextUrl.origin,
            bareHost
          );
          if (wwwResolution.unavailable) {
            return customDomainLookupUnavailable();
          }
          if (wwwResolution.slug && wwwResolution.tlsActive) {
            // Build the destination from a FIXED origin, then assign the path
            // and query: `new URL(pathname + search, base)` would treat a path
            // starting with "//" as a new authority, turning this into an
            // arbitrary-destination redirect. The pathname setter can only
            // mutate the path, never the authority. The fixed https origin
            // also avoids emitting an http:// Location (the internal request
            // scheme is http behind the edge proxy — same hardening as the
            // www→apex block above). Any port is stripped.
            const dest = new URL(`https://${bareHost}`);
            dest.pathname = pathname;
            dest.search = search;
            return NextResponse.redirect(dest, 301);
          }
        }
      }
    }
  }

  // Web Bot Auth signature directory. Handled here (after the www->apex redirect
  // so it canonicalizes, but before any host-specific routing) so the same
  // canonical key directory is served on the platform host AND on every seller
  // custom domain.
  if (pathname === "/.well-known/http-message-signatures-directory") {
    const res = NextResponse.rewrite(
      new URL(
        "/api/.well-known/http-message-signatures-directory",
        request.url
      ),
      { request: { headers: stripInternalHeaders(request.headers) } }
    );
    res.headers.set(RL_SKIP_HEADER, "1");
    return res;
  }

  // RFC 9728 protected-resource metadata (machine-readable scopes_supported).
  // Served on EVERY host — apex, legacy alias, seller custom domains, self-host
  // — because the UCP/MCP API answers on all of them and RFC 9728 §3.1 lets a
  // client construct this URL from whatever resource origin it's calling. The
  // route derives `resource` from the request Host, so the §3.3 rule (clients
  // discard metadata whose resource doesn't match the serving host) holds
  // everywhere. Handled before host-specific routing, like the Web Bot Auth
  // signature directory above.
  if (pathname === "/.well-known/oauth-protected-resource") {
    const res = NextResponse.rewrite(
      new URL("/api/.well-known/oauth-protected-resource", request.url),
      { request: { headers: stripInternalHeaders(request.headers) } }
    );
    res.headers.set(RL_SKIP_HEADER, "1");
    return res;
  }

  if (pathname === "/.well-known/oauth-protected-resource/api/mcp") {
    const res = NextResponse.rewrite(
      new URL("/api/.well-known/oauth-protected-resource/api/mcp", request.url),
      { request: { headers: stripInternalHeaders(request.headers) } }
    );
    res.headers.set(RL_SKIP_HEADER, "1");
    return res;
  }

  if (pathname === "/.well-known/oauth-protected-resource/api/mcp/openai") {
    const res = NextResponse.rewrite(
      new URL(
        "/api/.well-known/oauth-protected-resource/api/mcp/openai",
        request.url
      ),
      { request: { headers: stripInternalHeaders(request.headers) } }
    );
    res.headers.set(RL_SKIP_HEADER, "1");
    return res;
  }

  // RFC 8414 authorization-server metadata (auth.md agent-auth discovery).
  // Same every-host rule as the PRM rewrite above: clients derive this URL
  // from the origin they're calling, and the route derives `issuer` from the
  // request Host so the issuer/endpoint origins always match the serving host.
  if (pathname === "/.well-known/oauth-authorization-server") {
    const res = NextResponse.rewrite(
      new URL("/api/.well-known/oauth-authorization-server", request.url),
      { request: { headers: stripInternalHeaders(request.headers) } }
    );
    res.headers.set(RL_SKIP_HEADER, "1");
    return res;
  }

  // Marketplace listing and domain-verification documents. Handlers 404 off
  // the platform host. Served before host routing so verifiers are not
  // redirected.
  const marketplaceWellKnown: Record<string, string> = {
    "/.well-known/ai-catalog.json": "/api/.well-known/ai-catalog.json",
    "/.well-known/mcp-registry-auth": "/api/.well-known/mcp-registry-auth",
    "/.well-known/openai-apps-challenge":
      "/api/.well-known/openai-apps-challenge",
    "/.well-known/google-connected-apps":
      "/api/.well-known/google-connected-apps",
  };
  const marketplaceRewrite = marketplaceWellKnown[pathname];
  if (marketplaceRewrite) {
    const res = NextResponse.rewrite(new URL(marketplaceRewrite, request.url), {
      request: { headers: stripInternalHeaders(request.headers) },
    });
    res.headers.set(RL_SKIP_HEADER, "1");
    return res;
  }

  // Single-tenant self-host mode. When SS_SELF_HOST is on, this whole instance
  // serves exactly one seller's storefront regardless of host: the marketplace,
  // Nostr discovery, and platform Pro-billing surfaces are hidden, and every
  // other path is served under the owner's /stall/<slug>. We take this branch
  // before any host-based routing so it applies on localhost, *.replit.app, and
  // the seller's own domain alike. The slug/pubkey come from the environment —
  // no per-host DB lookup. If self-host is enabled but the slug is missing we
  // FAIL CLOSED with a clear misconfiguration error rather than falling back to
  // the full multi-tenant platform (which would expose the marketplace,
  // discovery, and every other seller on what is meant to be a private,
  // single-tenant instance).
  // Legacy MM_* env names remain honored so pre-rename self-host installs
  // keep working on upgrade.
  const selfHostEnabled = /^(1|true|yes|on)$/i.test(
    (process.env.SS_SELF_HOST ?? process.env.MM_SELF_HOST ?? "").trim()
  );
  // IndexNow keys are public proof of control, scoped to the apex only.
  const key = indexNowKey();
  if (key && pathname === `/${key}.txt`) {
    if (selfHostEnabled || hostStripPort(hostname) !== SITE_HOST)
      return new NextResponse(null, { status: 404 });
    return new NextResponse(key, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }
  const selfHostSlug = (
    process.env.SS_SELF_HOST_SLUG ??
    process.env.MM_SELF_HOST_SLUG ??
    ""
  ).trim();
  if (selfHostEnabled) {
    if (!selfHostSlug) {
      return new NextResponse(
        "Self-host mode is enabled (SS_SELF_HOST) but SS_SELF_HOST_SLUG is " +
          "not set. Configure your storefront slug to start serving your store.",
        {
          status: 503,
          headers: { "content-type": "text/plain; charset=utf-8" },
        }
      );
    }
    return routeSelfHost(request, selfHostSlug);
  }

  // UCP discovery profile. On the platform host this is the aggregate
  // marketplace profile; custom domains serve their own seller-scoped profile
  // inside the custom-domain block below (so the guard here is platform-only).
  // Unlike /.well-known/agent.json (identical on every host) the UCP profile is
  // host-scoped, so it is NOT short-circuited at the top of the router.
  if (!isCustomDomain(hostname) && pathname === "/.well-known/ucp") {
    return NextResponse.rewrite(new URL("/api/.well-known/ucp", request.url), {
      request: { headers: stripInternalHeaders(request.headers) },
    });
  }

  // Content negotiation for LLMs/agents on the main platform host only. Custom
  // domains fall through to their own storefront routing below.
  if (!isCustomDomain(hostname) && isAgentViewPath(pathname)) {
    const format = negotiateAgentFormat(
      request.headers.get("accept") || "",
      request.headers.get("user-agent") || ""
    );
    if (format) {
      const url = new URL("/api/agent-view", request.url);
      url.searchParams.set("path", pathname);
      url.searchParams.set("format", format);
      // Forward path/format via request headers too: NextResponse.rewrite can
      // override the destination query string with the original request's, so
      // headers are the reliable channel for the API route to read.
      const requestHeaders = stripInternalHeaders(request.headers);
      requestHeaders.set("x-agent-view-path", pathname);
      requestHeaders.set("x-agent-view-format", format);
      const res = NextResponse.rewrite(url, {
        request: { headers: requestHeaders },
      });
      res.headers.set("Vary", "Accept, User-Agent");
      res.headers.set(RL_SKIP_HEADER, "1");
      return res;
    }
  }

  // Per-stall GEO/feed files on the platform host: /stall/<slug>/rss.xml,
  // /feed.xml, and /sitemap.xml are served as the seller's own tailored feed /
  // sitemap (blog posts + products) by stall-agent-view. Unlike the homepage
  // these are explicit file paths, so they're routed regardless of Accept.
  // Custom domains + self-host map the same files from their own root below.
  if (!isCustomDomain(hostname)) {
    const stallFileMatch = pathname.match(STALL_PLATFORM_FILE_REGEX);
    if (stallFileMatch && stallFileMatch[1] && stallFileMatch[2]) {
      let stallSlug = "";
      try {
        stallSlug = decodeURIComponent(stallFileMatch[1]);
      } catch {
        stallSlug = "";
      }
      // Format comes from the shared STALL_GEO_DYNAMIC_FORMAT table — the
      // regex above only matches its keys, so this lookup always resolves.
      const format =
        stallSlug && stallSlug !== "_custom-domain"
          ? STALL_GEO_DYNAMIC_FORMAT[`/${stallFileMatch[2]}`]
          : undefined;
      if (format) {
        return buildStallAgentViewRewrite(
          request,
          stripInternalHeaders(request.headers),
          stallSlug,
          format
        );
      }
    }
  }

  // Per-stall content negotiation on the platform host: /stall/<slug> can be
  // served as tailored markdown/JSON/plain-text for agents. Custom domains are
  // handled separately inside their own block below.
  if (!isCustomDomain(hostname)) {
    const stallMatch = pathname.match(/^\/stall\/([^/]+)\/?$/);
    if (stallMatch && stallMatch[1]) {
      let stallSlug = "";
      try {
        stallSlug = decodeURIComponent(stallMatch[1]);
      } catch {
        // Malformed percent-encoding — leave blank so we skip negotiation and
        // let the normal route handle (and 404) it instead of throwing.
        stallSlug = "";
      }
      if (stallSlug && stallSlug !== "_custom-domain") {
        const format = negotiateAgentFormat(
          request.headers.get("accept") || "",
          request.headers.get("user-agent") || ""
        );
        if (format) {
          return buildStallAgentViewRewrite(
            request,
            stripInternalHeaders(request.headers),
            stallSlug,
            format
          );
        }
      }
    }
  }

  // Per-stall single blog post content negotiation on the platform host:
  // /stall/<slug>/blog/<postSlug> can be served as tailored markdown/JSON/
  // plain-text/llms for agents, including the full article body. Browsers and
  // SEO/social bots keep getting the HTML article (its OG/JSON-LD SSR).
  if (!isCustomDomain(hostname)) {
    const postMatch = pathname.match(/^\/stall\/([^/]+)\/blog\/([^/]+)\/?$/);
    if (postMatch && postMatch[1] && postMatch[2]) {
      let stallSlug = "";
      let postSlug = "";
      try {
        stallSlug = decodeURIComponent(postMatch[1]);
        postSlug = decodeURIComponent(postMatch[2]);
      } catch {
        stallSlug = "";
        postSlug = "";
      }
      if (stallSlug && stallSlug !== "_custom-domain" && postSlug) {
        const format = negotiatePostFormat(
          request,
          request.headers.get("accept") || "",
          request.headers.get("user-agent") || ""
        );
        if (format) {
          return buildStallAgentViewRewrite(
            request,
            stripInternalHeaders(request.headers),
            stallSlug,
            format,
            postSlug
          );
        }
      }
    }
  }

  if (isCustomDomain(hostname)) {
    // Static assets pass through BEFORE the host lookup so they never hit
    // the DB. The GEO/agent files + well-known routes are excluded inside
    // the shared helper — they're served dynamically + tailored below.
    const staticPassthrough = routeSellerStaticPassthrough(request, pathname);
    if (staticPassthrough) return staticPassthrough;

    // Look up the shop slug for this custom domain up-front so we can flag
    // every render with `x-ss-custom-domain` + `x-ss-shop-slug`. _app.tsx
    // reads these in getInitialProps to suppress the platform TopNav and
    // wrap the page in the storefront chrome on the very first SSR pass
    // (no client-side flash).
    const origin = request.nextUrl.origin;
    const resolution =
      pathname.startsWith("/api/") || pathname === "/.well-known/agent.json"
        ? { slug: null as string | null, pubkey: null as string | null }
        : await lookupByHost(origin, hostname);
    const slug = resolution.slug;
    const pubkey = resolution.pubkey;
    if (resolution.unavailable) {
      return customDomainLookupUnavailable();
    }

    // No paid plan: the stall lives at /stall/<slug> on the platform. 307 so
    // the domain comes back as soon as the seller subscribes again. The
    // `via=domain` marker stops a cached stall-to-domain 308 from looping.
    if (
      "paused" in resolution &&
      resolution.paused &&
      slug &&
      !pathname.startsWith("/api/") &&
      !pathname.startsWith("/.well-known/")
    ) {
      // Platform pages and root files keep their path.
      const keep = /^\/(stall|listing|cart)(\/|$)|\.[a-z0-9]+$/i.test(pathname);
      const path = keep
        ? pathname
        : `/stall/${encodeURIComponent(slug)}${pathname === "/" ? "" : pathname}`;
      const target = new URL(path, SITE_URL);
      target.search = search;
      target.searchParams.set("via", "domain");
      return NextResponse.redirect(target, 307);
    }

    const buildHeaders = () => {
      const h = stripInternalHeaders(request.headers);
      h.set("x-ss-custom-domain", "1");
      h.set("x-ss-custom-domain-host", hostname);
      // Pass the original public pathname so SSR can emit correct canonical
      // and og:url for this custom domain (the internal Next.js rewrite turns
      // "/" into "/stall/<slug>", but the canonical must stay at the seller
      // domain's public path, e.g. "https://farmer.com/" not
      // "https://milk.market/stall/farmname").
      h.set("x-ss-original-path", pathname || "/");
      if (slug) h.set("x-ss-shop-slug", slug);
      // Seed SSR with the seller pubkey so _app.tsx can mount the storefront
      // wrapper on first render. Without this, the page renders once bare,
      // fetches the slug client-side, then remounts inside the wrapper —
      // visible as a flash or, in Safari with stale SW caches, a blank screen.
      if (pubkey) h.set("x-ss-shop-pubkey", pubkey);
      return h;
    };

    // Shared seller-host core (GEO files, well-known surfaces, homepage/blog
    // content negotiation, platform-page passthrough) — identical branches to
    // routeSelfHost, so a fix can't land in only one copy.
    const ctx: SellerHostRouting = {
      request,
      pathname,
      slug,
      pubkey,
      buildHeaders,
    };
    const shared = routeSellerHostCore(ctx);
    if (shared) return shared;

    // API routes: gate to the allow-list. Storefront browsing + checkout +
    // account flows on the custom domain still call back into the platform's
    // shared APIs (Stripe, Lightning, email, etc.) so they need to pass.
    if (pathname.startsWith("/api/")) {
      const allowed = CUSTOM_DOMAIN_API_ALLOWLIST.some((p) =>
        pathname.startsWith(p)
      );
      if (!allowed) {
        // Proxy-generated rejection — no limiter ran, so it must not inherit
        // the advisory budget stamp (notably /api/mcp, which is platform-only).
        const res = NextResponse.json(
          { error: "Not available on this domain" },
          { status: 403 }
        );
        res.headers.set(RL_SKIP_HEADER, "1");
        return res;
      }
      return NextResponse.next({ request: { headers: buildHeaders() } });
    }

    if (!slug) {
      // Fallback: render the legacy custom-domain placeholder which does a
      // client-side lookup and surfaces a "domain not configured" message.
      return NextResponse.rewrite(
        new URL(
          `/stall/_custom-domain?domain=${encodeURIComponent(
            hostname
          )}&path=${encodeURIComponent(pathname)}`,
          request.url
        ),
        { request: { headers: buildHeaders() } }
      );
    }

    // Shared tail: stall-prefix idempotency + the generic /stall/<slug>
    // rewrite.
    return routeSellerHostStallRewrite(ctx, search);
  }

  if (
    pathname.match(/^\/npub[a-zA-Z0-9]+$/) &&
    !pathname.startsWith("/marketplace/")
  ) {
    const url = new URL(`/marketplace${pathname}`, request.url);
    return NextResponse.redirect(url, 308);
  }

  if (
    pathname.match(/^\/naddr[a-zA-Z0-9]+$/) &&
    !pathname.startsWith("/listing/")
  ) {
    const url = new URL(`/listing${pathname}`, request.url);
    return NextResponse.redirect(url, 308);
  }

  if (pathname.startsWith("/naddr") && !pathname.startsWith("/communities/")) {
    try {
      const decoded = nip19.decode(pathname.substring(1));
      if (decoded.type === "naddr" && decoded.data.kind === 34550) {
        return NextResponse.redirect(
          new URL(`/communities${pathname}`, request.url),
          308
        );
      }
    } catch {
      /* ignore */
    }
  }

  return NextResponse.next({
    request: { headers: stripInternalHeaders(request.headers) },
  });
}

// Resolve the configured self-host owner pubkey to lowercase hex. Accepts an
// npub or 64-char hex; returns null for anything else (the header is simply
// omitted, so a malformed value can never seed SSR with a bogus pubkey).
function selfHostPubkeyHex(): string | null {
  const raw = (
    process.env.SS_SELF_HOST_PUBKEY ??
    process.env.MM_SELF_HOST_PUBKEY ??
    ""
  ).trim();
  if (!raw) return null;
  if (raw.startsWith("npub1")) {
    try {
      const decoded = nip19.decode(raw);
      if (decoded.type === "npub" && typeof decoded.data === "string") {
        return decoded.data.toLowerCase();
      }
    } catch {
      return null;
    }
    return null;
  }
  if (/^[0-9a-f]{64}$/i.test(raw)) return raw.toLowerCase();
  return null;
}

// Route a request on a single-tenant self-host instance. Shares the seller-
// host routing core with the custom-domain block above (static passthrough,
// GEO/agent files, well-known surfaces, content negotiation, platform pages,
// stall rewrite) and keeps only its genuine differences: the slug/pubkey come
// from the environment (no per-host DB lookup), and the self-host hiding
// rules (marketplace/discovery/Pro-billing pages → home; billing/Connect
// APIs → 404). The hiding rules run after the shared core — safe because the
// blocked page/API path sets are disjoint from every shared-core branch.
function routeSelfHost(request: NextRequest, slug: string) {
  const { pathname, search } = request.nextUrl;
  const hostname = (request.headers.get("host") || "").toLowerCase();
  const pubkey = selfHostPubkeyHex();

  const buildHeaders = () => {
    const h = stripInternalHeaders(request.headers);
    // Reuse the custom-domain SSR signals so _app.tsx wraps every page in the
    // storefront chrome and suppresses the platform TopNav on the first render.
    h.set("x-ss-custom-domain", "1");
    h.set("x-ss-self-host", "1");
    h.set("x-ss-custom-domain-host", hostname);
    h.set("x-ss-original-path", pathname || "/");
    h.set("x-ss-shop-slug", slug);
    if (pubkey) h.set("x-ss-shop-pubkey", pubkey);
    return h;
  };

  // Static assets pass through as-is; the GEO/agent files + well-known routes
  // are excluded inside the shared helper so the platform's static copies
  // (e.g. nostr.json) are never served on the seller's own domain.
  const staticPassthrough = routeSellerStaticPassthrough(request, pathname);
  if (staticPassthrough) return staticPassthrough;

  // Shared seller-host core — identical branches to the custom-domain block.
  // The endpoints scope themselves to the configured owner via server env,
  // not a header.
  const ctx: SellerHostRouting = {
    request,
    pathname,
    slug,
    pubkey,
    buildHeaders,
  };
  const shared = routeSellerHostCore(ctx);
  if (shared) return shared;

  // Hidden surfaces (marketplace, Nostr discovery, Pro-billing pages) redirect
  // back to the storefront home, which then renders the owner's stall.
  if (isSelfHostBlockedPage(pathname)) {
    return NextResponse.redirect(new URL("/", request.url), 307);
  }

  // API routing: refuse the platform billing + Stripe Connect endpoints that
  // have no meaning on a single-tenant instance; pass everything else through
  // (storefront, payments, MCP, email, etc.) with the self-host headers.
  if (pathname.startsWith("/api/")) {
    if (isSelfHostBlockedApi(pathname)) {
      return NextResponse.json(
        { error: "Not available on this instance" },
        { status: 404 }
      );
    }
    return NextResponse.next({ request: { headers: buildHeaders() } });
  }

  // Shared tail: stall-prefix idempotency + the generic /stall/<slug>
  // rewrite (root → stall homepage; everything else nested under the stall).
  return routeSellerHostStallRewrite(ctx, search);
}
