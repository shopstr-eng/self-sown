// Pre-release source check for the regulation corpus. Network-dependent, so
// it is run by hand before a launch or review round — never in CI:
//
//   pnpm run regulations:check-sources
//
// It reports (1) every citation and agency-contact URL that no longer
// resolves, and (2) rows whose last verification is older than the
// freshness window. It does NOT decide whether the law still says what the
// corpus says; a reachable page can still have changed. That remains the
// reviewer's job — this script only tells them where to look first.

import {
  WEDGE_AGENCY_CONTACTS,
  WEDGE_CORPUS,
} from "@/utils/regulations/corpus";

const FRESHNESS_DAYS = 90;
const TIMEOUT_MS = 20_000;
const CONCURRENCY = 6;
// Some agency sites refuse requests that don't look like a browser.
const USER_AGENT =
  "Mozilla/5.0 (compatible; SelfSownRegulationSourceCheck/1.0; +https://self-sown.com)";

type Outcome =
  | { kind: "ok"; status: number }
  | { kind: "blocked"; status: number }
  | { kind: "broken"; detail: string };

async function check(url: string): Promise<Outcome> {
  for (const method of ["HEAD", "GET"] as const) {
    try {
      const response = await fetch(url, {
        method,
        redirect: "follow",
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await response.body?.cancel();
      if (response.ok) return { kind: "ok", status: response.status };
      // Many servers reject HEAD; retry the same URL with GET.
      if (method === "HEAD") continue;
      if ([401, 403, 429].includes(response.status)) {
        return { kind: "blocked", status: response.status };
      }
      return { kind: "broken", detail: `HTTP ${response.status}` };
    } catch {
      if (method === "HEAD") continue;
      // Timeouts and TLS failures are often this environment, not the page
      // (some state sites block cloud ranges or serve incomplete cert
      // chains that browsers repair). Surface them for a manual check.
      return { kind: "blocked", status: 0 };
    }
  }
  return { kind: "broken", detail: "no response" };
}

async function main() {
  const urls = new Map<string, string[]>();
  for (const rule of WEDGE_CORPUS) {
    urls.set(rule.citation_url, [
      ...(urls.get(rule.citation_url) ?? []),
      rule.id,
    ]);
  }
  for (const contact of WEDGE_AGENCY_CONTACTS) {
    const label = `${contact.state} agency contact`;
    urls.set(contact.contact_url, [
      ...(urls.get(contact.contact_url) ?? []),
      label,
    ]);
  }

  const entries = [...urls.entries()];
  const results: Array<[string, string[], Outcome]> = [];
  for (let i = 0; i < entries.length; i += CONCURRENCY) {
    const batch = entries.slice(i, i + CONCURRENCY);
    results.push(
      ...(await Promise.all(
        batch.map(
          async ([url, users]) =>
            [url, users, await check(url)] as [string, string[], Outcome]
        )
      ))
    );
  }

  const broken = results.filter(([, , outcome]) => outcome.kind === "broken");
  const blocked = results.filter(([, , outcome]) => outcome.kind === "blocked");
  const now = Date.now();
  const stale = WEDGE_CORPUS.filter(
    (rule) =>
      (now - Date.parse(`${rule.last_verified_at}T00:00:00Z`)) / 86_400_000 >
      FRESHNESS_DAYS
  );

  console.log(
    `Checked ${results.length} unique source URLs: ${results.length - broken.length - blocked.length} reachable, ${blocked.length} need a manual check, ${broken.length} broken.`
  );
  for (const [url, users, outcome] of broken) {
    console.log(
      `BROKEN  ${url} (${outcome.kind === "broken" ? outcome.detail : ""}) — used by ${users.length}: ${users.slice(0, 4).join(", ")}${users.length > 4 ? ", …" : ""}`
    );
  }
  for (const [url, , outcome] of blocked) {
    console.log(
      `CHECK BY HAND  ${url} (${outcome.kind === "blocked" && outcome.status ? `HTTP ${outcome.status}` : "no connection from this environment"})`
    );
  }
  console.log(
    `${stale.length} of ${WEDGE_CORPUS.length} rules were last verified more than ${FRESHNESS_DAYS} days ago.`
  );

  if (broken.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
