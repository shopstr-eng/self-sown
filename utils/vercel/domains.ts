export interface VercelDnsRecord {
  type: string;
  host: string;
  value: string;
  note: string;
}

export interface VercelDomainState {
  name: string;
  verified: boolean;
  verification: Array<{
    type: string;
    domain: string;
    value: string;
    reason?: string;
  }>;
  misconfigured: boolean;
  records: VercelDnsRecord[];
  conflict: boolean;
  error?: string;
}

export type VercelFetch = (
  url: string,
  init?: RequestInit
) => Promise<Response>;

function teamQuery(): string {
  const teamId = (process.env.VERCEL_TEAM_ID || "").trim();
  return teamId ? `?teamId=${encodeURIComponent(teamId)}` : "";
}

function projectId(): string {
  return (process.env.VERCEL_PROJECT_ID || "").trim();
}

function token(): string {
  return (process.env.VERCEL_API_TOKEN || "").trim();
}

export function vercelDomainApiConfigured(): boolean {
  return Boolean(token() && projectId());
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

async function vercelRequest(
  path: string,
  init: RequestInit,
  fetchImpl: VercelFetch
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetchImpl(`https://api.vercel.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token()}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

function preferredCname(config: Record<string, unknown>): string {
  const ranked = Array.isArray(config.recommendedCNAME)
    ? [
        ...(config.recommendedCNAME as Array<{
          rank?: unknown;
          value?: string;
        }>),
      ].sort((a, b) => Number(a.rank) - Number(b.rank))
    : [];
  return ranked[0]?.value || "cname.vercel-dns.com";
}

function preferredA(config: Record<string, unknown>): string[] {
  const ranked = Array.isArray(config.recommendedIPv4)
    ? [
        ...(config.recommendedIPv4 as Array<{
          rank?: unknown;
          value?: unknown;
        }>),
      ].sort((a, b) => Number(a.rank) - Number(b.rank))
    : [];
  const value = ranked[0]?.value;
  return Array.isArray(value)
    ? value.filter((ip) => typeof ip === "string")
    : [];
}

export function recordsFromVercel(
  domain: string,
  added: Record<string, unknown>,
  config: Record<string, unknown>
): VercelDnsRecord[] {
  const apex = domain.split(".").length <= 2;
  const records: VercelDnsRecord[] = [];
  if (apex) {
    for (const ip of preferredA(config)) {
      records.push({
        type: "A",
        host: "@",
        value: ip,
        note: "Point the root domain at Vercel.",
      });
    }
    records.push({
      type: "CNAME",
      host: "www",
      value: preferredCname(config),
      note: "Optional www host. Vercel can redirect www to the root domain.",
    });
  } else {
    const host = domain.split(".").slice(0, -2).join(".") || domain;
    records.push({
      type: "CNAME",
      host,
      value: preferredCname(config),
      note: "Point this hostname at Vercel.",
    });
  }
  const challenges = Array.isArray(added.verification)
    ? added.verification
    : [];
  for (const challenge of challenges) {
    if (!challenge || typeof challenge !== "object") continue;
    const item = challenge as {
      type?: unknown;
      domain?: unknown;
      value?: unknown;
      reason?: unknown;
    };
    if (item.type === "TXT" && typeof item.value === "string") {
      records.push({
        type: "TXT",
        host:
          typeof item.domain === "string" ? item.domain : `_vercel.${domain}`,
        value: item.value,
        note:
          typeof item.reason === "string"
            ? item.reason
            : "Add this TXT record so Vercel can verify the domain. Required when the domain is already used on another Vercel account.",
      });
    }
  }
  return records;
}

export async function addVercelDomain(
  domain: string,
  opts: { redirect?: string; fetchImpl?: VercelFetch } = {}
): Promise<VercelDomainState> {
  const fetchImpl = opts.fetchImpl || fetch;
  const added = await vercelRequest(
    `/v10/projects/${encodeURIComponent(projectId())}/domains${teamQuery()}`,
    {
      method: "POST",
      body: JSON.stringify({
        name: domain,
        ...(opts.redirect
          ? { redirect: opts.redirect, redirectStatusCode: 308 }
          : {}),
      }),
    },
    fetchImpl
  );
  const addError = asRecord(added.body.error);
  const conflict =
    added.status === 409 ||
    addError.code === "domain_already_in_use" ||
    /already/i.test(String(addError.message || ""));
  if (added.status >= 400 && added.status !== 409) {
    return {
      name: domain,
      verified: false,
      verification: [],
      misconfigured: true,
      records: [],
      conflict,
      error:
        (typeof addError.message === "string" && addError.message) ||
        `Vercel add failed (${added.status})`,
    };
  }
  const config = await vercelRequest(
    `/v6/domains/${encodeURIComponent(domain)}/config?projectIdOrName=${encodeURIComponent(projectId())}${teamQuery().replace("?", "&")}`,
    { method: "GET" },
    fetchImpl
  );
  const payload = added.status === 409 ? added.body : added.body;
  return {
    name: domain,
    verified: Boolean(payload?.verified),
    verification: Array.isArray(payload.verification)
      ? (payload.verification as VercelDomainState["verification"])
      : [],
    misconfigured: config.body?.misconfigured !== false,
    records: recordsFromVercel(domain, payload, config.body),
    conflict,
    error: conflict
      ? "This domain is already attached to another Vercel account. Add the TXT record below, then check again."
      : undefined,
  };
}

export async function verifyVercelDomain(
  domain: string,
  fetchImpl: VercelFetch = fetch
): Promise<VercelDomainState> {
  const verified = await vercelRequest(
    `/v9/projects/${encodeURIComponent(projectId())}/domains/${encodeURIComponent(domain)}/verify${teamQuery()}`,
    { method: "POST" },
    fetchImpl
  );
  const config = await vercelRequest(
    `/v6/domains/${encodeURIComponent(domain)}/config?projectIdOrName=${encodeURIComponent(projectId())}${teamQuery().replace("?", "&")}`,
    { method: "GET" },
    fetchImpl
  );
  const verifyError = asRecord(verified.body.error);
  const ok = verified.status < 400 && verified.body.verified === true;
  return {
    name: domain,
    verified: ok,
    verification: Array.isArray(verified.body.verification)
      ? (verified.body.verification as VercelDomainState["verification"])
      : [],
    misconfigured: Boolean(config.body.misconfigured),
    records: recordsFromVercel(domain, verified.body, config.body),
    conflict: /another|existing_project_domain|txt_on_another/i.test(
      String(verifyError.code || verifyError.message || "")
    ),
    error:
      verified.status >= 400
        ? (typeof verifyError.message === "string" && verifyError.message) ||
          "Verification is still pending."
        : undefined,
  };
}

export async function removeVercelDomain(
  domain: string,
  fetchImpl: VercelFetch = fetch
): Promise<void> {
  await vercelRequest(
    `/v9/projects/${encodeURIComponent(projectId())}/domains/${encodeURIComponent(domain)}${teamQuery()}`,
    { method: "DELETE" },
    fetchImpl
  );
}
