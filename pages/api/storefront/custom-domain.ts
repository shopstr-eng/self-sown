import type { NextApiRequest, NextApiResponse } from "next";
import crypto from "crypto";
import dns from "dns";
import { promisify } from "util";
import { getDbPool } from "@/utils/db/db-service";
import { verifyNostrAuth } from "@/utils/stripe/verify-nostr-auth";
import { checkRateLimit, getRequestIp } from "@/utils/rate-limit";
import {
  classifyDomain,
  deleteDomainByPubkey,
  getDomainByPubkey,
  isValidDomain,
  markAdminNotified,
  upsertPendingDomain,
} from "@/utils/db/custom-domains";
import { sendCustomDomainAdminNotification } from "@/utils/email/email-service";
import { advanceCustomDomainStatus } from "@/utils/custom-domain-lifecycle";
import { requireProEntitlement } from "@/utils/pro/require-pro";
import { getMembershipView } from "@/utils/pro/membership";
import {
  customDomainApexIps,
  customDomainApexResolveHost,
  customDomainCnameTarget,
  customDomainVerifyTxt,
  vercelCustomDomainsEnabled,
} from "@/utils/custom-domain-config";
import {
  attachDomainOnVercel,
  detachDomainOnVercel,
} from "@/utils/custom-domain-vercel";

const pool = getDbPool();

const RATE_LIMIT = { limit: 20, windowMs: 60 * 1000 };

// Recipient for new-domain notifications. When unset, the email helper
// falls back to SendGrid's verified `from_email` (operator's own mailbox)
// so notifications are never silently dropped.
const ADMIN_EMAIL = process.env.DOMAINS_ADMIN_EMAIL || undefined;
const REPLIT_DEPLOYMENT_HOST = customDomainCnameTarget();
const APEX_RESOLVE_HOST = customDomainApexResolveHost();

// Static deployment-wide verification record provided by Replit when the
// deployment is first connected to a custom domain. Same value for every
// seller domain on this deployment, so we surface it directly instead of
// asking the admin to enter it per-domain. Configured via env vars so the
// actual deployment-specific values never live in source control.
const REPLIT_VERIFY_TXT_VALUE = customDomainVerifyTxt();
const REPLIT_DEPLOYMENT_IP = customDomainApexIps()[0] || "";

const resolve4 = promisify(dns.resolve4);

let cachedApexIps: { ips: string[]; at: number } | null = null;
const APEX_IP_TTL_MS = 5 * 60 * 1000;

async function getApexIps(): Promise<string[]> {
  // Allow operator-supplied list (highest priority).
  const envList = (process.env.CUSTOM_DOMAIN_APEX_IPS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (envList.length > 0) return envList;

  if (cachedApexIps && Date.now() - cachedApexIps.at < APEX_IP_TTL_MS) {
    return cachedApexIps.ips;
  }
  try {
    const ips = await resolve4(APEX_RESOLVE_HOST);
    cachedApexIps = { ips, at: Date.now() };
    return ips;
  } catch {
    // Fall back to the known deployment IP so sellers always see something
    // actionable, even if DNS lookup fails in the API process.
    return REPLIT_DEPLOYMENT_IP ? [REPLIT_DEPLOYMENT_IP] : [];
  }
}

/**
 * Compute the "host" / "name" value the seller should enter in their DNS
 * provider's UI. Most registrars expect the *subdomain portion only* (or "@"
 * for the apex), not the full FQDN. e.g. for `shop.example.com` the host is
 * `shop`; for `example.com` the host is `@`.
 */
function dnsHostForDomain(domain: string): string {
  const labels = domain.toLowerCase().trim().split(".");
  // Heuristic mirrors classifyDomain: 2 labels => apex, 3+ => subdomain.
  if (labels.length <= 2) return "@";
  return labels.slice(0, labels.length - 2).join(".");
}

function dnsHostForTxt(domain: string): string {
  const labels = domain.toLowerCase().trim().split(".");
  if (labels.length <= 2) return "_self-sown";
  return `_self-sown.${labels.slice(0, labels.length - 2).join(".")}`;
}

async function buildInstructions(domain: string, token: string) {
  const type = classifyDomain(domain);
  const apexIps = await getApexIps();
  const apexValue =
    apexIps.length > 0
      ? apexIps.join(", ")
      : `Resolve A record of ${APEX_RESOLVE_HOST} and use those IPs (or contact ${ADMIN_EMAIL || "support"}).`;
  const recordHost = dnsHostForDomain(domain);
  const txtHost = dnsHostForTxt(domain);
  const fqdnHint = `Full record name: _self-sown.${domain}`;
  // www variant guidance only makes sense for apex domains
  // (www.yourdomain.com). www.shop.yourdomain.com is not a thing buyers type.
  // Without this record the platform's www→apex redirect (proxy.ts) is never
  // reached — the request dies at the DNS layer first.
  const www =
    type === "apex"
      ? {
          type: "CNAME",
          host: "www",
          value: REPLIT_DEPLOYMENT_HOST,
          note: `Recommended: add this CNAME so https://www.${domain} also works (it redirects to ${domain}). Without it, buyers typing "www.${domain}" hit a browser error before any redirect can happen. If your DNS provider auto-created a "URL forwarding"/parking record for www, delete it — those shadow the real record and break HTTPS.`,
        }
      : null;
  return {
    domainType: type,
    www,
    txt: {
      type: "TXT",
      host: txtHost,
      value: token,
      note: `Add this TXT record to prove you own the domain. Required. Most registrars want just the subdomain portion in the host/name field, enter "${txtHost}". ${fqdnHint}.`,
    },
    subdomain: {
      type: "CNAME",
      host: recordHost,
      value: REPLIT_DEPLOYMENT_HOST,
      note:
        recordHost === "@"
          ? "Use this if you're connecting a subdomain (e.g. shop.yourdomain.com). Switch to the subdomain instructions below."
          : `Use this if you're connecting a subdomain. In your DNS provider's host/name field enter "${recordHost}" (not the full domain).`,
    },
    apex: {
      type: "A",
      host: "@",
      value: apexValue,
      ips: apexIps,
      note: `Use this if you're connecting your root domain (e.g. yourdomain.com). In the host/name field enter "@" (some providers use a blank value or the literal apex domain; "@" is the most common). Add one A record per IP shown. Some DNS providers also support ALIAS/ANAME records pointing to ${APEX_RESOLVE_HOST}.`,
    },
    replitVerify: REPLIT_VERIFY_TXT_VALUE
      ? {
          type: "TXT",
          host: "@",
          value: REPLIT_VERIFY_TXT_VALUE,
          note: `Add this TXT record so Replit can verify the domain before issuing a TLS certificate. In the host/name field enter "@" (or leave it blank, since the record should sit at the root of your domain, ${domain}). The value is the same for every Self-sown storefront because it identifies our deployment, not your individual domain.`,
        }
      : null,
    recommended: type === "apex" ? "apex" : "subdomain",
  };
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method === "POST" || req.method === "DELETE") {
    const rate = await checkRateLimit(
      "custom-domain",
      getRequestIp(req),
      RATE_LIMIT,
      res
    );
    if (!rate.ok) {
      res.setHeader(
        "Retry-After",
        String(Math.max(0, Math.ceil((rate.resetAt - Date.now()) / 1000)))
      );
      return res.status(429).json({ error: "Too many requests" });
    }
  }

  if (req.method === "POST") {
    const { pubkey, domain, signedEvent } = req.body ?? {};

    if (!pubkey || !domain) {
      return res.status(400).json({ error: "pubkey and domain are required" });
    }
    if (!signedEvent) {
      return res.status(400).json({ error: "signedEvent is required" });
    }

    const cleanDomain = String(domain).toLowerCase().trim();
    if (!isValidDomain(cleanDomain)) {
      return res.status(400).json({ error: "Invalid domain format" });
    }

    const authResult = verifyNostrAuth(
      signedEvent,
      pubkey,
      "custom-domain-write" as any,
      {
        method: "POST",
        path: "/api/storefront/custom-domain",
        fields: { domain: cleanDomain },
      } as any
    );
    if (!authResult.valid) {
      return res
        .status(401)
        .json({ error: authResult.error || "Authentication failed" });
    }

    // Custom domains are a Pro-only feature. Blocks free, read-only and
    // hidden sellers from attaching/refreshing a domain. (DELETE stays open
    // so a lapsed seller can always detach their domain.)
    if (!(await requireProEntitlement(pubkey, res))) return;

    const slugResult = await pool.query(
      "SELECT slug FROM shop_slugs WHERE pubkey = $1",
      [pubkey]
    );
    if (slugResult.rows.length === 0) {
      return res
        .status(400)
        .json({ error: "You must set up a shop slug first" });
    }
    const shopSlug = slugResult.rows[0].slug as string;

    const verificationToken = crypto.randomBytes(16).toString("hex");
    const domainType = classifyDomain(cleanDomain);

    try {
      const row = await upsertPendingDomain({
        pubkey,
        domain: cleanDomain,
        shopSlug,
        domainType,
        verificationToken,
      });

      const vercelState = await attachDomainOnVercel(
        pubkey,
        cleanDomain,
        req.body?.wwwRedirect !== false
      );

      // Replit still needs an admin to attach the domain. Vercel does not.
      if (!vercelCustomDomainsEnabled()) {
        sendCustomDomainAdminNotification(ADMIN_EMAIL, {
          domain: cleanDomain,
          domainType,
          shopSlug,
          sellerPubkey: pubkey,
          verificationToken,
        })
          .then((ok) => {
            if (ok) markAdminNotified(pubkey).catch(() => {});
          })
          .catch((err) => {
            console.error("Failed to send admin domain notification:", err);
          });
      }

      return res.status(200).json({
        domain: cleanDomain,
        verified: Boolean(vercelState?.verified),
        domainType,
        verificationToken,
        tlsStatus: row.tls_status,
        providerStatus: vercelState
          ? vercelState.verified
            ? "verified"
            : vercelState.error
              ? "error"
              : "pending"
          : null,
        providerError: vercelState?.error || null,
        instructions: vercelState
          ? {
              vercel: vercelState.records,
              recommended: domainType === "apex" ? "apex" : "subdomain",
            }
          : await buildInstructions(cleanDomain, verificationToken),
      });
    } catch (error: any) {
      if (error?.code === "23505") {
        return res
          .status(409)
          .json({ error: "This domain is already registered" });
      }
      console.error("Custom domain error:", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  }

  if (req.method === "GET") {
    const { pubkey } = req.query;
    if (!pubkey || typeof pubkey !== "string") {
      return res.status(400).json({ error: "pubkey parameter required" });
    }

    try {
      const row = await getDomainByPubkey(pubkey);
      if (!row) return res.status(200).json(null);
      // Advance the lifecycle on every dashboard load so the seller sees the
      // true status without waiting for an admin: pending_dns flips to
      // dns_verified once DNS matches, dns_verified/attached flips to active
      // once the certificate is live. Forward-only; failures leave the
      // stored status untouched.
      const adv = await advanceCustomDomainStatus(row);
      const providerRecords = (row as { provider_records?: unknown })
        .provider_records;
      return res.status(200).json({
        domain: row.domain,
        verified: adv.verified,
        // False without a paid plan: public links then use /stall/<slug>.
        live: (await getMembershipView(pubkey)).isPro,
        domainType: row.domain_type,
        verificationToken: row.verification_token,
        tlsStatus: adv.to,
        attachedAt: row.attached_at,
        createdAt: row.created_at,
        providerStatus:
          (row as { provider_status?: string }).provider_status || null,
        providerError:
          (row as { provider_error?: string }).provider_error || null,
        instructions: providerRecords
          ? { vercel: providerRecords }
          : row.verification_token
            ? await buildInstructions(row.domain, row.verification_token)
            : null,
      });
    } catch (error) {
      console.error("Custom domain lookup error:", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  }

  if (req.method === "DELETE") {
    const { pubkey, signedEvent } = req.body ?? {};
    if (!pubkey) {
      return res.status(400).json({ error: "pubkey is required" });
    }
    if (!signedEvent) {
      return res.status(400).json({ error: "signedEvent is required" });
    }

    const authResult = verifyNostrAuth(
      signedEvent,
      pubkey,
      "custom-domain-write" as any,
      { method: "DELETE", path: "/api/storefront/custom-domain" } as any
    );
    if (!authResult.valid) {
      return res
        .status(401)
        .json({ error: authResult.error || "Authentication failed" });
    }

    try {
      const existing = await getDomainByPubkey(pubkey);
      if (existing?.domain) await detachDomainOnVercel(existing.domain);
      await deleteDomainByPubkey(pubkey);
      return res.status(200).json({ success: true });
    } catch (error) {
      console.error("Custom domain delete error:", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  }

  return res.status(405).json({ error: "Method not allowed" });
}
