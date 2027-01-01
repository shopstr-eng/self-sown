import { SITE_HOST } from "@/utils/site-url";

/** CNAME target shown to sellers. Defaults stay on the current Replit host. */
export function customDomainCnameTarget(): string {
  return (
    process.env.CUSTOM_DOMAIN_CNAME_TARGET ||
    process.env.REPLIT_DEPLOYMENT_HOST ||
    "milk-market.replit.app"
  )
    .trim()
    .toLowerCase();
}

export function customDomainApexIps(): string[] {
  return (
    process.env.CUSTOM_DOMAIN_APEX_IPS ||
    process.env.REPLIT_DEPLOYMENT_IP ||
    ""
  )
    .split(",")
    .map((ip) => ip.trim())
    .filter(Boolean);
}

export function customDomainVerifyTxt(): string {
  return (
    process.env.CUSTOM_DOMAIN_VERIFY_TXT ||
    process.env.REPLIT_VERIFY_TXT_VALUE ||
    ""
  ).trim();
}

export function customDomainApexResolveHost(): string {
  return (process.env.CUSTOM_DOMAIN_APEX_HOST || SITE_HOST).toLowerCase();
}

export function vercelCustomDomainsEnabled(): boolean {
  return (
    (process.env.CUSTOM_DOMAIN_PROVIDER || "").trim().toLowerCase() === "vercel"
  );
}
