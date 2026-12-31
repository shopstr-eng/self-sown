import { useRouter } from "next/router";
import Head from "next/head";
import { WHITEBUTTONCLASSNAMES } from "@/utils/STATIC-VARIABLES";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";
import { SITE_URL } from "@/utils/site-url";

// Developer/agent portal: the one human-readable page that ties together every
// machine-readable surface (MCP, UCP, OpenAPI, discovery documents) plus the
// error-model and versioning contracts agents can rely on. Keep claims here
// consistent with public/llms.txt and public/.well-known/*.

const INIT_CURL = `curl -X POST ${SITE_URL}/api/mcp \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
      "protocolVersion": "2025-03-26",
      "capabilities": {},
      "clientInfo": { "name": "my-agent", "version": "0.1.0" }
    }
  }'`;

const TOOLS_LIST_CURL = `curl -X POST ${SITE_URL}/api/mcp \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\
  -H "mcp-session-id: <session id from the initialize response>" \\
  -d '{ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }'`;

const ERROR_EXAMPLE = `{
  "error": "Not found",
  "code": "not_found",
  "status": 404,
  "documentation": {
    "openapi": "${SITE_URL}/openapi.json",
    "mcp": "${SITE_URL}/.well-known/mcp.json",
    "agents": "${SITE_URL}/agents.txt"
  }
}`;

const CLI_QUICKSTART = `npx @self-sown/cli onboard --name my-agent --save
npx @self-sown/cli search "raw milk"
npx @self-sown/cli map search --location Sacramento --product dairy --dist 25
npx @self-sown/cli fees --monthly-sales 2000 --orders 40 --aov 50 --platform barn2door --json
npx @self-sown/cli checkout create --product <product-id> --quantity 1`;

const MACHINE_READABLE: { href: string; label: string; blurb: string }[] = [
  {
    href: "/openapi.json",
    label: "openapi.json",
    blurb: "OpenAPI 3.1 document covering every public endpoint.",
  },
  {
    href: "/.well-known/mcp.json",
    label: ".well-known/mcp.json",
    blurb: "MCP discovery document (streamable HTTP JSON-RPC 2.0).",
  },
  {
    href: "/agents.txt",
    label: "agents.txt",
    blurb: "Allowed actions, rate limits, and access rules for agents.",
  },
  {
    href: "/skill.md",
    label: "skill.md",
    blurb: "Agent skill: how an agent should drive Self-sown.",
  },
  {
    href: "/agent/getting-started.md",
    label: "agent/getting-started.md",
    blurb:
      "MCP getting-started guide. Same file as resource selfsown://docs/getting-started.",
  },
  {
    href: "/llms.txt",
    label: "llms.txt",
    blurb: "Concise site index for language models.",
  },
  {
    href: "/llms-full.txt",
    label: "llms-full.txt",
    blurb: "Expanded plain-text description of the whole platform.",
  },
  {
    href: "/.well-known/agent-card.json",
    label: "agent-card.json",
    blurb: "Google A2A agent card describing capabilities.",
  },
  {
    href: "/.well-known/ucp",
    label: ".well-known/ucp",
    blurb:
      "Universal Commerce Protocol profile (REST catalog + checkout sessions).",
  },
  {
    href: "/.well-known/l402.json",
    label: "l402.json",
    blurb: "Facilitator-agnostic L402 (HTTP 402) pay-per-request standard.",
  },
  {
    href: "/.well-known/x402.json",
    label: "x402.json",
    blurb:
      "x402 v2 payments (exact scheme, Bitcoin Lightning): agent-paid endpoints and buyer-side payment tooling.",
  },
  {
    href: "/.well-known/http-message-signatures-directory",
    label: "http-message-signatures-directory",
    blurb: "Ed25519 JWK Set for verifying Web Bot Auth message signatures.",
  },
  {
    href: "/rss.xml",
    label: "rss.xml",
    blurb: "Public marketplace listings as an RSS 2.0 feed.",
  },
  {
    href: "/feeds/products.xml",
    label: "feeds/products.xml",
    blurb:
      "Google Merchant / X Shopping product feed (RSS 2.0 + g: namespace). CSV at /feeds/products.csv.",
  },
  {
    href: "/sitemap.xml",
    label: "sitemap.xml",
    blurb: "XML sitemap of primary pages.",
  },
];

function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="shadow-neo mt-4 overflow-x-auto rounded-lg border-2 border-black bg-zinc-900 p-4 text-sm text-zinc-100">
      <code>{children}</code>
    </pre>
  );
}

export default function Developers() {
  const router = useRouter();

  return (
    <>
      <Head>
        <title>Developers & AI Agents | Self-sown</title>
        <meta
          name="description"
          content="Build on Self-sown: MCP server, CLI, and UCP REST catalog and checkout for AI agents, with OpenAPI docs, error model, rate limits, and deprecation policy."
        />
      </Head>
      <div className="flex min-h-screen flex-col bg-white py-8 md:pb-20">
        <div className="container mx-auto max-w-4xl px-4">
          <div className="mb-12">
            <button
              onClick={() => router.back()}
              className={`${WHITEBUTTONCLASSNAMES} mb-8 flex items-center gap-2`}
            >
              <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
              Back
            </button>
            <h1 className="text-center text-5xl font-bold text-black">
              Self-sown for Developers & AI Agents
            </h1>
            <p className="mt-4 text-center text-lg text-zinc-600">
              Self-sown is built to be operated by machines: search the catalog,
              place orders, and run a stall through documented, machine-readable
              interfaces.
            </p>
          </div>

          {/* Quickstart */}
          <div className="mb-12">
            <h2 className="mb-6 text-2xl font-bold text-black">Quickstart</h2>
            <div className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
              <p className="text-zinc-700">
                The fastest way in is the Model Context Protocol server at{" "}
                <code className="rounded bg-zinc-100 px-1">/api/mcp</code>. The{" "}
                <code className="rounded bg-zinc-100 px-1">initialize</code>{" "}
                handshake, tool listing, and the public read tools (product
                search and details, plus `search_map`, `get_pricing` and
                `estimate_fees`) work without an API key. Sellers on the Herd
                plan can also skip writing code entirely: Sprout, the built-in
                AI helper (<em>Settings → Sprout</em>), drives this same server
                conversationally.
              </p>
              <p className="mt-4 text-zinc-700">
                Self-serve all the way: the free tier needs no sales contact,
                new sellers get a 30-day Herd trial, and agents can bootstrap an
                account and API key programmatically with{" "}
                <code className="rounded bg-zinc-100 px-1">
                  POST /api/mcp/onboard
                </code>
                .
              </p>
              <CodeBlock>{INIT_CURL}</CodeBlock>
              <p className="mt-4 text-zinc-700">
                The response carries an{" "}
                <code className="rounded bg-zinc-100 px-1">mcp-session-id</code>{" "}
                header. Send it back on every follow-up request:
              </p>
              <CodeBlock>{TOOLS_LIST_CURL}</CodeBlock>
              <p className="mt-4 text-zinc-700">
                User-connected clients should sign in with OAuth 2.1
                (authorization code + PKCE) using the discovery documents at{" "}
                <code className="rounded bg-zinc-100 px-1">
                  /.well-known/oauth-protected-resource/api/mcp
                </code>{" "}
                and{" "}
                <code className="rounded bg-zinc-100 px-1">
                  /.well-known/oauth-authorization-server
                </code>
                . To buy, manage orders, or administer a stall with a key,
                create an API key under <em>Settings → API keys</em> and send it
                as{" "}
                <code className="rounded bg-zinc-100 px-1">
                  Authorization: Bearer ss_…
                </code>
                . Keys come in three scopes: <strong>read</strong>,{" "}
                <strong>read_write</strong> (adds purchasing), and{" "}
                <strong>full_access</strong> (adds stall/account management).
              </p>
              <p className="mt-4 text-zinc-700">
                Directory listing:{" "}
                <a
                  href="https://glama.ai/mcp/connectors/com.self-sown/self-sown"
                  className="underline"
                >
                  Glama
                </a>
                .
              </p>
              <p className="mt-4 text-zinc-700">
                After{" "}
                <code className="rounded bg-zinc-100 px-1">initialize</code>,
                stay in the MCP session: call{" "}
                <code className="rounded bg-zinc-100 px-1">resources/list</code>{" "}
                for the skill and how-to guides (the same files as{" "}
                <a href="/skill.md" className="underline">
                  /skill.md
                </a>{" "}
                and{" "}
                <code className="rounded bg-zinc-100 px-1">
                  /agent/getting-started.md
                </code>
                ), and{" "}
                <code className="rounded bg-zinc-100 px-1">prompts/list</code>{" "}
                for{" "}
                <code className="rounded bg-zinc-100 px-1">
                  getting_started
                </code>
                ,{" "}
                <code className="rounded bg-zinc-100 px-1">find_and_order</code>
                ,{" "}
                <code className="rounded bg-zinc-100 px-1">
                  find_producers_near_me
                </code>
                , <code className="rounded bg-zinc-100 px-1">open_stall</code>,{" "}
                <code className="rounded bg-zinc-100 px-1">
                  compare_platform_fees
                </code>
                ,{" "}
                <code className="rounded bg-zinc-100 px-1">developer_auth</code>
                , and{" "}
                <code className="rounded bg-zinc-100 px-1">report_issue</code>.
                When a tool fails or a capability is missing, call{" "}
                <code className="rounded bg-zinc-100 px-1">report_issue</code>{" "}
                (`bug`, `feature_request`, or `gave_up`). That write is marked
                destructive so clients ask the user to approve before sending;
                the server strips likely secrets before storing the report.
              </p>
            </div>
          </div>

          {/* UCP */}
          <div className="mb-12">
            <h2 className="mb-6 text-2xl font-bold text-black">
              REST alternative: UCP
            </h2>
            <div className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
              <p className="text-zinc-700">
                Prefer plain REST? The Universal Commerce Protocol endpoints
                expose the same catalog and order pipeline:{" "}
                <code className="rounded bg-zinc-100 px-1">
                  GET /api/ucp/catalog/search
                </code>{" "}
                and{" "}
                <code className="rounded bg-zinc-100 px-1">
                  GET /api/ucp/catalog/lookup
                </code>{" "}
                read products, and{" "}
                <code className="rounded bg-zinc-100 px-1">
                  POST /api/ucp/checkout/sessions
                </code>{" "}
                places an order (requires a read_write key). Response shapes are
                published as JSON Schema at{" "}
                <code className="rounded bg-zinc-100 px-1">
                  /api/ucp/schemas/product.json
                </code>{" "}
                and{" "}
                <code className="rounded bg-zinc-100 px-1">
                  /api/ucp/schemas/checkout-session.json
                </code>
                , the checkout request body is published at{" "}
                <code className="rounded bg-zinc-100 px-1">
                  /api/ucp/schemas/checkout-session-create.json
                </code>
                , and all are referenced from the OpenAPI document.
              </p>
            </div>
          </div>

          {/* CLI */}
          <div className="mb-12">
            <h2 className="mb-6 text-2xl font-bold text-black">
              Terminal alternative: CLI
            </h2>
            <div className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
              <p className="text-zinc-700">
                No MCP runtime? The official CLI wraps the same public catalog
                and checkout endpoints, and its{" "}
                <code className="rounded bg-zinc-100 px-1">onboard</code>{" "}
                command mints a free shopping API key:
              </p>
              <CodeBlock>{CLI_QUICKSTART}</CodeBlock>
              <p className="mt-4 text-zinc-700">
                Zero dependencies, JSON in and out. Saved keys are origin-bound
                and stored at{" "}
                <code className="rounded bg-zinc-100 px-1">
                  ~/.config/selfsown/config.json
                </code>{" "}
                (mode 0600). Install from{" "}
                <a
                  href="https://www.npmjs.com/package/@self-sown/cli"
                  className="underline"
                >
                  npm
                </a>{" "}
                or read the source at{" "}
                <code className="rounded bg-zinc-100 px-1">packages/cli</code>{" "}
                in the repo.
              </p>
            </div>
          </div>

          {/* Machine-readable surfaces */}
          <div className="mb-12">
            <h2 className="mb-6 text-2xl font-bold text-black">
              Machine-readable surfaces
            </h2>
            {/* Plain anchors, not next/link: these are raw file/endpoint
                URLs, and client-side routing would render the not-found
                catch-all (with the navbar) instead of the file. */}
            <div className="grid gap-4 sm:grid-cols-2">
              {MACHINE_READABLE.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="shadow-neo block rounded-lg border-2 border-black bg-white p-4 transition-transform hover:-translate-y-0.5"
                >
                  <div className="font-mono text-sm font-bold text-black">
                    {item.label}
                  </div>
                  <div className="mt-1 text-sm text-zinc-600">{item.blurb}</div>
                </a>
              ))}
            </div>
            <p className="mt-4 text-sm text-zinc-600">
              Seller custom domains and self-hosted instances serve the same
              discovery documents and honor the same content negotiation, so an
              agent can treat any Self-sown storefront as a first-class
              endpoint.
            </p>
          </div>

          {/* Error model */}
          <div className="mb-12">
            <h2 className="mb-6 text-2xl font-bold text-black">Error model</h2>
            <div className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
              <p className="text-zinc-700">
                Every error response carries a human-readable{" "}
                <code className="rounded bg-zinc-100 px-1">error</code> string.
                Agent-facing endpoints add a stable machine-readable{" "}
                <code className="rounded bg-zinc-100 px-1">code</code> plus
                discovery links — branch on{" "}
                <code className="rounded bg-zinc-100 px-1">code</code>, never on
                prose. Rate limiting returns 429 with{" "}
                <code className="rounded bg-zinc-100 px-1">
                  retryAfterSeconds
                </code>{" "}
                in the body and a{" "}
                <code className="rounded bg-zinc-100 px-1">Retry-After</code>{" "}
                header. The MCP endpoint speaks JSON-RPC 2.0, so its errors
                arrive in the JSON-RPC error envelope (
                <code className="rounded bg-zinc-100 px-1">error.code</code> /{" "}
                <code className="rounded bg-zinc-100 px-1">error.message</code>)
                instead of this REST shape.
              </p>
              <CodeBlock>{ERROR_EXAMPLE}</CodeBlock>
              <p className="mt-4 text-zinc-700">
                Unknown routes are content-negotiated: send{" "}
                <code className="rounded bg-zinc-100 px-1">
                  Accept: text/markdown
                </code>{" "}
                and a 404 comes back as markdown with links to the documents
                above; otherwise it comes back as the JSON shape shown here.
              </p>
            </div>
          </div>

          {/* Rate limits */}
          <div className="mb-12" id="rate-limits">
            <h2 className="mb-6 text-2xl font-bold text-black">Rate limits</h2>
            <div className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
              <ul className="list-disc space-y-2 pl-5 text-zinc-700">
                <li>
                  Throttled endpoints return standard{" "}
                  <code className="rounded bg-zinc-100 px-1">
                    RateLimit-Limit
                  </code>
                  ,{" "}
                  <code className="rounded bg-zinc-100 px-1">
                    RateLimit-Remaining
                  </code>
                  ,{" "}
                  <code className="rounded bg-zinc-100 px-1">
                    RateLimit-Reset
                  </code>
                  , and{" "}
                  <code className="rounded bg-zinc-100 px-1">
                    RateLimit-Policy
                  </code>{" "}
                  headers (plus{" "}
                  <code className="rounded bg-zinc-100 px-1">
                    X-RateLimit-*
                  </code>{" "}
                  mirrors) on every response once a request is accepted for
                  processing, so agents can self-throttle in real time. A
                  request rejected before a limiter runs — for example an
                  unsupported{" "}
                  <code className="rounded bg-zinc-100 px-1">API-Version</code>{" "}
                  pin — may omit numeric headers.
                </li>
                <li>
                  Exceeding a limit returns 429 with a{" "}
                  <code className="rounded bg-zinc-100 px-1">Retry-After</code>{" "}
                  header and a{" "}
                  <code className="rounded bg-zinc-100 px-1">
                    retryAfterSeconds
                  </code>{" "}
                  body field.
                </li>
                <li>
                  An endpoint whose normal responses lack numeric rate-limit
                  headers is not throttled — no fictional budgets are
                  advertised. MCP budgets are published in{" "}
                  <code className="rounded bg-zinc-100 px-1">agents.txt</code>{" "}
                  (/api/mcp: 600 requests/minute per IP, 300/minute per API key;
                  anonymous initialize: 30/minute); every other throttled
                  endpoint declares its own budget in its response headers.
                </li>
              </ul>
            </div>
          </div>

          {/* Versioning policy */}
          <div className="mb-12" id="versioning">
            <h2 className="mb-6 text-2xl font-bold text-black">
              Versioning policy
            </h2>
            <div className="shadow-neo rounded-lg border-2 border-black bg-white p-6">
              <ul className="list-disc space-y-2 pl-5 text-zinc-700">
                <li>
                  The OpenAPI document is semantically versioned (current: 2.x,
                  see{" "}
                  <code className="rounded bg-zinc-100 px-1">info.version</code>{" "}
                  and{" "}
                  <code className="rounded bg-zinc-100 px-1">
                    x-versioning-policy
                  </code>
                  ).
                </li>
                <li>
                  Every <code className="rounded bg-zinc-100 px-1">/api/*</code>{" "}
                  response carries an{" "}
                  <code className="rounded bg-zinc-100 px-1">API-Version</code>{" "}
                  header with the served major version. Pin a version by sending{" "}
                  <code className="rounded bg-zinc-100 px-1">
                    API-Version: 2
                  </code>
                  ; an unsupported value fails closed with a 400{" "}
                  <code className="rounded bg-zinc-100 px-1">
                    unsupported_api_version
                  </code>{" "}
                  error instead of silently serving a different contract.
                </li>
                <li>
                  Additive changes — new endpoints, new optional fields, new
                  enum values — can ship at any time. Clients must ignore
                  unknown fields.
                </li>
                <li>
                  Breaking changes — removed or renamed fields or endpoints,
                  newly required parameters — ship only in a new major version.
                </li>
                <li>
                  Deprecated operations carry the{" "}
                  <code className="rounded bg-zinc-100 px-1">Deprecation</code>{" "}
                  response header and, once a removal date is set, the{" "}
                  <code className="rounded bg-zinc-100 px-1">Sunset</code>{" "}
                  header (RFC 8594), at least 90 days before removal.
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
