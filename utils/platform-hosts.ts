import { LEGACY_SITE_HOST, SITE_HOST } from "@/utils/site-url";

const BUILTIN_PLATFORM_SUFFIXES = [
  SITE_HOST,
  LEGACY_SITE_HOST,
  "replit.app",
  "replit.dev",
  "repl.co",
  "vercel.app",
];

function extraHosts(): string[] {
  return (process.env.PLATFORM_HOSTS || "")
    .split(",")
    .map((host) => host.trim().toLowerCase().replace(/:\d+$/, ""))
    .filter(Boolean);
}

export function platformHostSuffixes(): string[] {
  const hosts = [...BUILTIN_PLATFORM_SUFFIXES, ...extraHosts()];
  const vercel = (process.env.VERCEL_URL || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  if (vercel) hosts.push(vercel);
  return hosts.filter(
    (host, index, all) => host && all.indexOf(host) === index
  );
}

export function isPlatformHost(rawHost: string): boolean {
  const host = rawHost.split(":")[0]?.toLowerCase() ?? "";
  if (!host) return false;
  if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") {
    return true;
  }
  return platformHostSuffixes().some(
    (suffix) => host === suffix || host.endsWith("." + suffix)
  );
}
