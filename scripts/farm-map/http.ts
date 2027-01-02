import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";

export const FARM_MAP_IMPORT_UA = "Self-sown farm map (https://self-sown.com)";

const CACHE_DIR = path.join(process.cwd(), "scripts/farm-map/.cache");

export async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchCached(
  url: string,
  delayMs: number
): Promise<{ ok: boolean; status: number; body: string }> {
  await mkdir(CACHE_DIR, { recursive: true });
  const key = Buffer.from(url).toString("hex").slice(0, 80);
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- The joined path is built from repository files, test fixtures, or a hex cache key, not request input.
  const file = path.join(CACHE_DIR, key);
  try {
    const cached = await readFile(file, "utf8");
    return { ok: true, status: 200, body: cached };
  } catch {
    // Cache miss.
  }
  await sleep(delayMs);
  const response = await fetch(url, {
    headers: { "User-Agent": FARM_MAP_IMPORT_UA },
  });
  const body = await response.text();
  if (response.status === 403 || response.status === 429) {
    return { ok: false, status: response.status, body };
  }
  if (response.ok) await writeFile(file, body);
  return { ok: response.ok, status: response.status, body };
}

export async function robotsAllows(
  origin: string,
  pathname: string
): Promise<boolean> {
  const robots = await fetchCached(`${origin}/robots.txt`, 500);
  if (!robots.ok) return true;
  const lines = robots.body.split(/\r?\n/);
  let applies = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^user-agent:\s*\*/i.test(trimmed)) applies = true;
    else if (/^user-agent:/i.test(trimmed)) applies = false;
    if (applies && /^disallow:\s*(\S+)/i.test(trimmed)) {
      const rule = trimmed.split(":")[1]?.trim() ?? "";
      if (rule && pathname.startsWith(rule)) return false;
    }
  }
  return true;
}
