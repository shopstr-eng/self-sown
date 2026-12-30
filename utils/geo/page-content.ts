// Machine-readable representations of the main content pages, used for
// content negotiation: when an LLM/agent requests one of these paths with
// `Accept: text/markdown`, `Accept: application/json`, or `Accept: text/plain`
// (or identifies as a known LLM crawler), it receives this structured content
// instead of the full HTML app shell. Browsers and SEO/social crawlers keep
// getting the normal HTML so OpenGraph and SSR behaviour are untouched.

import { SITE_URL } from "@/utils/site-url";
import { SEO_PAGES, seoPageToMarkdown } from "@/utils/seo";
import { SEO_PAGE_META } from "@/utils/seo/meta";
import {
  APPLE_PAY_SERVICE_DISCLAIMER,
  TAP_TO_PAY_FULL_DISCLAIMER,
} from "@self-sown/domain";

export interface PageContent {
  title: string;
  description: string;
  markdown: string;
}

const SITE = SITE_URL;

// Programmatic comparison/guide pages (/vs/*, /alternatives/*, /best/* plus
// the three hub indexes), generated from the utils/seo content registry so
// the agent-view representation can never drift from the HTML page.
const SEO_HUB_HEADINGS: Record<string, string> = {
  "/vs": "Honest comparisons",
  "/alternatives": "Platform alternatives",
  "/best": "Best-of guides for sellers",
};
const SEO_HUB_KINDS: Record<string, "vs" | "alternatives" | "best"> = {
  "/vs": "vs",
  "/alternatives": "alternatives",
  "/best": "best",
};

const SEO_GENERATED: Record<string, PageContent> = {};
// NB: the content maps are keyed by SLUG ("shopify"), so key the generated
// entries by page.path ("/vs/shopify") — the registry lookup key.
for (const page of Object.values(SEO_PAGES)) {
  SEO_GENERATED[page.path] = {
    title: page.metaTitle,
    description: page.metaDescription,
    markdown: seoPageToMarkdown(page, SITE),
  };
}
for (const [hubPath, kind] of Object.entries(SEO_HUB_KINDS)) {
  const meta = SEO_PAGE_META[hubPath];
  if (!meta) continue;
  const links = Object.values(SEO_PAGES)
    .filter((p) => p.kind === kind)
    .map((p) => `- [${p.metaTitle}](${SITE}${p.path}): ${p.metaDescription}`)
    .join("\n");
  SEO_GENERATED[hubPath] = {
    title: meta.title,
    description: meta.description,
    markdown: `# ${SEO_HUB_HEADINGS[hubPath]}\n\n${meta.description}\n\n${links}\n`,
  };
}

export const PAGE_CONTENT: Record<string, PageContent> = {
  "/": {
    title: "Sell Farm & Food Products Online Free | Self-sown",
    description:
      "List your products in minutes and keep 100% of every sale, with zero platform fees. Free forever, and no one can shut your store down. Built for local food producers, farmers, and artisan makers, with payments in Bitcoin, cards, or cash.",
    markdown: `# Self-sown

Self-sown is the local food and artisan goods marketplace at self-sown.com. In gardening, “self-sown” describes plants that grow from naturally scattered seeds. List your products in minutes, get paid directly, and keep everything you earn. Because it runs on Nostr, an open and decentralized network, your store and customer list belong to you, and no one can freeze your account or shut you down.

## What you can buy and sell
Farm-fresh produce, meat, eggs, dairy, baked goods, honey, preserves, and other local and handmade goods.

## Payments
Bitcoin over the Lightning Network, Cashu ecash, cards (Stripe or Square), and manual fiat (Venmo, Cash App, Zelle, and more). Sellers get paid directly, with no mandatory platform fees.

## Get started
- Browse the [marketplace](${SITE}/marketplace)
- Become a seller with the [Vendor Guide](${SITE}/vendor-guide)
- Learn more [about Self-sown](${SITE}/about) or read the [FAQ](${SITE}/faq)

## For AI agents
Use the Model Context Protocol server at \`${SITE}/api/mcp\`. See [/llms.txt](${SITE}/llms.txt), [/agents.txt](${SITE}/agents.txt), and [/skill.md](${SITE}/skill.md).`,
  },
  "/about": {
    title: "About Self-sown",
    description:
      "Self-sown connects farmers, food makers, and artisans directly with the people they feed, with no middlemen and no mandatory platform fees.",
    markdown: `# About Self-sown

Self-sown is the local food and artisan goods marketplace at self-sown.com. In gardening, “self-sown” describes plants that grow from naturally scattered seeds. The marketplace changed its name from Milk Market to Self-sown in 2026. Farmers, food makers, and artisans sell meat, eggs, produce, dairy, baked goods, honey, preserves, and handmade goods straight to their customers, set their own prices, and get paid directly.

Anyone can open a stall without asking permission. Under the hood, listings live on Nostr, an open network, so a producer's store and customer list belong to them and no single company can remove them.

## Who runs it
Self-sown is run by co-founders Cristian Alvarez-Hernandez and Zoé Marin, a couple who started and built it together in Seattle and now live in Port Angeles, Washington, where they are building their own homestead.

Self-sown is operated by Self-sown LLC, a wholly owned subsidiary of Shopstr Markets Inc.

## Why it exists
To rebuild local and decentralized food supply chains, giving producers a direct, sovereign channel to their customers and giving buyers transparent access to local food, paid for with open money (Bitcoin) or familiar methods (cards, fiat).

Links: [Marketplace](${SITE}/marketplace) · [Vendor Guide](${SITE}/vendor-guide) · [FAQ](${SITE}/faq) · [Contact](${SITE}/contact)`,
  },
  "/sprout": {
    title: "Chat with Sprout",
    description:
      "Sprout is Self-sown's AI market helper. Ask it to find local food, artisan goods, shops, reviews and discount codes.",
    markdown: `# Chat with Sprout

Sprout is Self-sown's AI market helper. Anyone can chat with Sprout at [${SITE}/sprout](${SITE}/sprout), no account needed.

## What you can ask

- What can I buy on here?
- What's popular right now?
- Are there any discount codes?
- Tell me about this marketplace.

Sprout reads public listings, shops and reviews. It can't see anyone's account or place orders. Herd sellers can also ask Sprout to help run their stall from Settings.

Sprout is an AI and can make mistakes. Chats are processed by Anthropic. Agents that want structured data should use the [MCP server](${SITE}/developers) instead.`,
  },
  "/manifesto": {
    title: "Free Food Manifesto",
    description:
      "The essay behind Self-sown: why our food systems are broken, and how free markets, encryption, and Bitcoin let producers and communities take food back.",
    markdown: `# Free Food Manifesto

This is a machine-readable summary. The authoritative essay is rendered at [${SITE}/manifesto](${SITE}/manifesto).

Our food systems are broken: grocery chains game convenience, greenwashed labels hide sourcing, animals and soil are mistreated, and 77 local farms close every day while regulation pushes producers out of the sales cycle. Small farms and artisan producers are regulated as if they were industrial plants, and selling directly to your own community is restricted or permit-gated across much of the developed world.

The essay argues that technology is the strongest tool against this regulatory capture: encrypted communication (Nostr) to organize buyers, co-ops, and pickup spots without platform surveillance, and Bitcoin as sound money for direct producer-to-consumer trade without banks or debasement.

Free and open food markets are the foundation of thriving communities; defending them takes community. — Cristian Alvarez-Hernandez, Founder @ Self-sown`,
  },
  "/faq": {
    title: "Self-sown FAQ",
    description:
      "Answers to common questions about Self-sown - payments, selling, privacy, Nostr, and AI-agent access.",
    markdown: `# Self-sown FAQ

**What can I sell?** Local food and goods of all kinds — meat, eggs, produce, dairy, baked goods, honey, preserves, and handmade goods.

**How do payments work?** Bitcoin (Lightning, Cashu ecash), card payments (Stripe or Square), and manual fiat. Buyers can check out as a guest with just an email, or with their own Nostr keys.

**Is it really permissionless?** Yes. Listings are Nostr events on open relays; there is no central approval step.

**How is my data handled?** Orders and messages are end-to-end encrypted (NIP-17). The platform caches public listings in PostgreSQL for search and fast page loads.

**Can AI agents use Self-sown?** Yes, via the Model Context Protocol server at \`${SITE}/api/mcp\`. See [/llms.txt](${SITE}/llms.txt) and [/skill.md](${SITE}/skill.md).`,
  },
  "/contact": {
    title: "Contact Self-sown",
    description: "Reach the Self-sown team via Nostr, GitHub, or email.",
    markdown: `# Contact Self-sown

- Email: hello@self-sown.com
- Nostr: ${SITE === SITE_URL ? "https://njump.me/self-sown@self-sown.com" : ""}
- Source code: https://github.com/shopstr-eng/self-sown

Want to browse local food? Visit the [marketplace](${SITE}/marketplace).`,
  },
  "/vendor-guide": {
    title: "Self-sown Vendor Guide",
    description:
      "Step-by-step guide to selling local food on Self-sown - account, membership, listings, orders, storefront, email flows, and AI agents.",
    markdown: `# Vendor Guide

How to start selling local food and goods on Self-sown.

1. **Create your account** with a Nostr identity (new or existing).
2. **Choose your membership**: a free plan with unlimited listings, custom stall design, custom product pages, a community page and Shippo shipping labels, Herd ($21/month or $168/year, saving 33%) with a 30-day free trial for new sellers, or Wrangler (one-time $2,100) for lifetime access to every Herd feature, plus the option to self-host a private, single-tenant copy of your store on your own server.
3. **List your first product**: title, description, price, images, categories, shipping, pickup, variants, and bulk pricing.
4. **Manage orders & communication** through encrypted buyer chat.
5. **Customize your storefront** (free): colors, fonts, page builder, custom product pages, SEO/OG meta, and a community page at /stall/your-name. Herd adds a custom domain, discount codes, affiliate management, and removal of the "Powered by Self-sown" line. Free stalls are managed by hand; the AI tools are Herd.
6. **Automate your email flows** (Herd): welcome series, order follow-ups, re-engagement, with open, click, and conversion analytics for every flow and one-time send. You can also send these emails (plus order confirmations) from your own SendGrid-authenticated domain; if your domain isn't verified, sending automatically falls back to the platform's verified sender so messages always go out. Analytics are private to each seller: every request is scoped to the seller's own account, so no other seller can see them and the platform does not access an individual seller's raw email analytics.
7. **Buy shipping labels** (free; Shippo bills you directly): connect your own Shippo account, quote live rates, buy labels, and issue returns from the orders dashboard.
8. **Connect AI agents with MCP** (Herd) so autonomous agents can manage listings and orders — or chat with Sprout, the built-in AI helper (Settings > Sprout), which drives the same MCP tools. Herd sellers can also connect their own LNbits Lightning node (Settings > Payments) so agent-paid Lightning checkouts (x402) are invoiced by — and settle directly to — their own infrastructure.
9. **Grow your business**: update listings, build relationships, share your story, and expand reach.

To accept card payments, connect either Stripe or Square (one card processor per stall, your choice). If you connect a Stripe account, you can also turn on automatic US sales tax (free). Stripe calculates it from the buyer's shipping address and shows it at checkout on card orders.

Start at the [marketplace](${SITE}/marketplace) or read the [FAQ](${SITE}/faq).`,
  },
  "/tap-to-pay": {
    title: "Tap to Pay on iPhone | Self-sown",
    description:
      "Accept contactless payments right on your iPhone with the Self-sown app — cards, Apple Pay, and digital wallets. Includes Apple's required legal disclaimers.",
    // The legal notices are the load-bearing content: every short-form
    // "Terms apply." placement clicks through to this page, so the FULL
    // disclaimer must appear here verbatim (imported from the sanctioned
    // copy module, never retyped).
    markdown: `# Tap to Pay on iPhone

Accept contactless payments right on your iPhone with the Self-sown app — physical debit and credit cards, Apple Pay, and other digital wallets. No extra terminals or hardware needed.

## Legal

${TAP_TO_PAY_FULL_DISCLAIMER}

${APPLE_PAY_SERVICE_DISCLAIMER}`,
  },
  "/terms": {
    title: "Self-sown Terms of Service",
    description:
      "Terms for Self-sown, a peer-to-peer marketplace for local food and artisan goods, including prohibited content and conduct.",
    markdown: `# Terms of Service

This is a machine-readable summary. The authoritative terms are rendered at [${SITE}/terms](${SITE}/terms).

Self-sown is operated by Self-sown LLC, a wholly owned subsidiary of Shopstr Markets Inc. It is a peer-to-peer commerce platform for local food and artisan goods, not an adult-content or sexual-services platform. The Terms prohibit nudity, pornography, sexually explicit material and services, sexual or sexually suggestive material, sexualized imagery, products marketed for sexual use, sexual exploitation, non-consensual intimate imagery, sexual content involving minors, and unlawful activity, transactions, goods, or services.

They also prohibit violent material (including real-world, fictional, or animated violence, injury, gore, cruelty, or abuse); offensive language (including minor profanity, moderate or strong swearing, sexual expletives, slurs, hateful or discriminatory language); references to, depictions of, promotion of, or transactions involving illegal or recreational drugs, controlled substances, drug paraphernalia, or misuse of medications; and age-restricted products or activities, including alcohol, tobacco, nicotine products, vapes, recreational cannabis, firearms, ammunition, explosives, gambling, betting, and lottery entries, even where otherwise lawful. Content encouraging suicide, self-harm, dangerous challenges, terrorism, or violent extremism is prohibited.

The restrictions apply to seller-created catalog content as well as other user contributions, including profiles, storefronts, listings, photos, videos, audio, posts, messages, and linked or embedded material. Restrictions on sexual material concern content and conduct, not a person's sexual orientation, gender identity, or other protected characteristics.

Supported public content and uploads undergo automated safety checks; unassessable content is withheld on Self-sown. Checks can make mistakes and do not assess encrypted private communications.

Nostr relays and third-party media hosts are independent. Self-sown may restrict access to services it operates for Terms violations, but cannot guarantee removal of original events or copies from independent relays or third-party hosts, which may also change media after a check. Producers and buyers transact directly; the platform provides discovery, caching, payment tools, and storefronts but is not a party to individual transactions. Use of the AI-agent (MCP) interface is subject to the policies in [/agents.txt](${SITE}/agents.txt).`,
  },
  "/privacy": {
    title: "Self-sown Privacy Policy",
    description: "How Self-sown handles data and privacy.",
    markdown: `# Privacy Policy

This is a machine-readable summary. The authoritative policy is rendered at [${SITE}/privacy](${SITE}/privacy).

Self-sown is operated by Self-sown LLC, a wholly owned subsidiary of Shopstr Markets Inc.

Orders and direct messages are end-to-end encrypted using Nostr (NIP-17 gift wraps). Public listings and profiles are cached in PostgreSQL for search and server-side rendering. Supported public content, images and PDFs are sent to Anthropic through our AI service for safety assessment, including proposed public uploads that may be rejected. Encrypted messages, private order records and encrypted private attachments are not sent to this classifier. Unassessable public content is withheld. Guest checkout requires only an email for order confirmation.`,
  },
  "/delete-account": {
    title: "Delete Account or Data | Self-sown",
    description:
      "How to request deletion of a Self-sown account or selected data.",
    markdown: `# Delete account or data

Use the public [deletion request page](${SITE}/delete-account) to sign in with the Nostr identity that owns the account and request deletion of your account or selected data categories.

Before confirmation, the page previews eligible records, blockers, and retention notes. Account deletion may be blocked by active subscriptions or unresolved funds. Signed Nostr deletion events are sent to your selected relays, but independent relays may retain copies and acknowledgement is not proof of erasure. Your Nostr identity, external funds, and third-party accounts are not deleted.

Do not share a private key in a text field. If you cannot sign in, use [account recovery](${SITE}/auth/recover).`,
  },
  "/map": {
    title: "Producer Map: Find Local Farms | Self-sown",
    description:
      "Find Self-sown producers by public location, category, pickup and delivery. Locations stay at the same coarse labels the marketplace shows.",
    markdown: `# Producer map

Search Self-sown farms and makers at ${SITE}/map by place name, latitude and longitude, radius, category, keyword, pickup and delivery. Results use the same public location labels as the marketplace. Pickup street addresses are not published.

Agents can call the public MCP tool \`search_map\` at ${SITE}/api/mcp or GET ${SITE}/api/map/search.`,
  },
  "/tools/farm-fee-calculator": {
    title: "Farm Fee Calculator: Self-sown vs Other Farm Stores",
    description:
      "See what a small farm would pay on Self-sown Free, Herd and Wrangler next to Barn2Door, Local Line, GrazeCart, Shopify and other stores with sourced fees.",
    markdown: `# What would this farm pay in store fees?

Self-sown Free is a $0 stall with no platform fee. Enter monthly sales, order count and average order value at ${SITE}/tools/farm-fee-calculator to compare Self-sown Free, Herd and Wrangler with Barn2Door, Local Line, GrazeCart, Shopify and other stores whose public prices are already sourced. Card processing is listed apart from platform fees. Prices checked December 21, 2026.

Agents can call the public MCP tools \`get_pricing\` and \`estimate_fees\` at ${SITE}/api/mcp.`,
  },
  ...SEO_GENERATED,
};

export function getPageContent(path: string): PageContent | null {
  const normalized =
    path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  return PAGE_CONTENT[normalized] ?? null;
}
