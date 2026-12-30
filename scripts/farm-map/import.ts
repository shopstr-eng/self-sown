import { fetchCached, robotsAllows } from "./http";

type SourceReport = {
  source: string;
  allowed: boolean;
  count: number;
  notes: string;
};

async function countRawmi(): Promise<SourceReport> {
  const origin = "https://rawmilkinstitute.org";
  if (!(await robotsAllows(origin, "/find-raw-milk"))) {
    return {
      source: "rawmi",
      allowed: false,
      count: 0,
      notes: "robots.txt disallows",
    };
  }
  const page = await fetchCached(`${origin}/listed-farmers`, 2000);
  const matches = page.body.match(/listed farmer|farm/gi) ?? [];
  const cards = page.body.match(/<h[1-3][^>]*>/gi) ?? [];
  return {
    source: "rawmi",
    allowed: page.ok,
    count: Math.max(cards.length, 0),
    notes: page.ok
      ? `parsed listed-farmers (${matches.length} farm mentions)`
      : `HTTP ${page.status}`,
  };
}

async function countGetRawMilk(): Promise<SourceReport> {
  const origin = "https://getrawmilk.com";
  if (!(await robotsAllows(origin, "/map/listings.json"))) {
    return {
      source: "getrawmilk",
      allowed: false,
      count: 0,
      notes: "robots.txt disallows",
    };
  }
  const page = await fetchCached(`${origin}/map/listings.json`, 2000);
  if (!page.ok) {
    return {
      source: "getrawmilk",
      allowed: true,
      count: 0,
      notes: `HTTP ${page.status}`,
    };
  }
  try {
    const json = JSON.parse(page.body) as unknown;
    const rows = Array.isArray(json)
      ? json
      : Array.isArray((json as { listings?: unknown[] }).listings)
        ? (json as { listings: unknown[] }).listings
        : [];
    return {
      source: "getrawmilk",
      allowed: true,
      count: rows.length,
      notes: "listings.json",
    };
  } catch {
    return {
      source: "getrawmilk",
      allowed: true,
      count: 0,
      notes: "JSON parse failed",
    };
  }
}

async function countRealMilk(): Promise<SourceReport> {
  const origin = "https://realmilk.com";
  if (!(await robotsAllows(origin, "/real-milk-finder/"))) {
    return {
      source: "realmilk",
      allowed: false,
      count: 0,
      notes: "robots.txt disallows",
    };
  }
  const page = await fetchCached(`${origin}/real-milk-finder/`, 10000);
  if (!page.ok) {
    return {
      source: "realmilk",
      allowed: true,
      count: 0,
      notes: `HTTP ${page.status}`,
    };
  }
  const match = page.body.match(/(\[\s*\{[\s\S]*?\}\s*\])/);
  if (!match) {
    const titles = page.body.match(/"title"\s*:/g) ?? [];
    return {
      source: "realmilk",
      allowed: true,
      count: titles.length,
      notes: "embedded JSON titles",
    };
  }
  try {
    const rows = JSON.parse(match[1]!) as unknown[];
    return {
      source: "realmilk",
      allowed: true,
      count: rows.length,
      notes: "embedded JSON",
    };
  } catch {
    const titles = page.body.match(/"title"\s*:/g) ?? [];
    return {
      source: "realmilk",
      allowed: true,
      count: titles.length,
      notes: "title count fallback",
    };
  }
}

async function countUsda(kind: string, url: string): Promise<SourceReport> {
  const page = await fetchCached(url, 3000);
  if (!page.ok) {
    return {
      source: kind,
      allowed: true,
      count: 0,
      notes: `HTTP ${page.status}`,
    };
  }
  try {
    const json = JSON.parse(page.body) as unknown;
    const rows = Array.isArray(json)
      ? json
      : Array.isArray((json as { data?: unknown[] }).data)
        ? (json as { data: unknown[] }).data
        : [];
    return {
      source: kind,
      allowed: true,
      count: rows.length,
      notes: "bulk JSON",
    };
  } catch {
    return {
      source: kind,
      allowed: true,
      count: 0,
      notes: "JSON parse failed",
    };
  }
}

async function main() {
  const dryRun = !process.argv.includes("--write");
  if (!dryRun) {
    console.error(
      "Refusing to write production data. Re-run without --write for a dry-run report."
    );
    process.exit(1);
  }
  const reports = [
    await countRawmi(),
    await countGetRawMilk(),
    await countRealMilk(),
    await countUsda(
      "usda-onfarm",
      "https://www.usdalocalfoodportal.com/api/download/?directory=onfarmmarket"
    ),
    await countUsda(
      "usda-csa",
      "https://www.usdalocalfoodportal.com/api/download/?directory=csa"
    ),
    await countUsda(
      "usda-farmersmarkets",
      "https://www.usdalocalfoodportal.com/api/download/?directory=farmersmarket"
    ),
  ];
  console.log(JSON.stringify({ dryRun: true, reports }, null, 2));
}

void main();
