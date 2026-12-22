// Manual operator CLI only. Never run from builds, hooks, or public requests.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { SITE_URL } from "../utils/site-url";
import { indexNowKey } from "../utils/seo/indexnow";
import { JSDOM } from "jsdom";

const host = "self-sown.com";
const origin = `https://${host}`;
async function read(url: string, type: string) {
  const res = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { Accept: type },
  });
  if (
    res.status !== 200 ||
    !res.headers.get("content-type")?.startsWith(type) ||
    /noindex|\bnone\b/i.test(res.headers.get("x-robots-tag") || "")
  )
    throw Error(`Not public: ${url}`);
  return res.text();
}
export function publicPage(path: string, sitemap: Set<string>) {
  const url = origin + path;
  if (
    !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(path) ||
    !sitemap.has(url) ||
    /^\/(?:api|auth|orders|wallet|delete-account|settings|onboarding|cart|admin)(?:\/|$)/.test(
      path
    )
  )
    throw Error(`Not an eligible sitemap path: ${path}`);
  return url;
}
export function fingerprint(url: string, html: string) {
  const doc = new JSDOM(html).window.document;
  const links = doc.querySelectorAll("link[rel=canonical]");
  const canonical = links[0]?.getAttribute("href");
  if (
    links.length !== 1 ||
    !canonical ||
    (canonical === origin ? origin + "/" : canonical) !== url ||
    Array.from(doc.querySelectorAll("meta[name]")).some(
      (m) =>
        /^(robots|bingbot)$/i.test(m.getAttribute("name")!) &&
        /noindex|\bnone\b/i.test(m.getAttribute("content") || "")
    )
  )
    throw Error(`Not indexable or canonical: ${url}`);
  doc.querySelectorAll("script,style,noscript").forEach((n) => n.remove());
  const content = doc.body.textContent?.replace(/\s+/g, " ").trim();
  if (!content || !doc.title) throw Error("Missing server content");
  return createHash("sha256")
    .update(
      JSON.stringify([
        doc.title,
        doc.querySelector("meta[name=description]")?.getAttribute("content"),
        content,
      ])
    )
    .digest("hex");
}
async function main() {
  const [mode, file, ...paths] = process.argv.slice(2);
  if (
    SITE_URL !== origin ||
    !file ||
    !mode ||
    !["--baseline", "--dry-run", "--send"].includes(mode) ||
    !paths.length ||
    paths.length > 100
  )
    throw Error(
      "Use --baseline, --dry-run or --send, snapshot filename and 1–100 production paths"
    );
  const previous: Record<string, string> =
    mode === "--baseline" ? {} : JSON.parse(readFileSync(file, "utf8"));
  const xml = await read(origin + "/sitemap.xml", "application/xml");
  const sitemap = new Set(
    Array.from(
      new JSDOM(xml, {
        contentType: "application/xml",
      }).window.document.querySelectorAll("loc"),
      (n) => n.textContent || ""
    )
  );
  const changed: string[] = [];
  for (const path of new Set(paths)) {
    const url = publicPage(path, sitemap);
    const hash = fingerprint(url, await read(url, "text/html"));
    if (previous[url] !== hash) changed.push(url);
    previous[url] = hash;
  }
  console.log(mode, changed);
  if (mode === "--dry-run") return;
  if (mode === "--send" && changed.length) {
    const key = indexNowKey();
    if (!key || (await read(`${origin}/${key}.txt`, "text/plain")) !== key)
      throw Error("Key verification failed");
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ host, key, urlList: changed }),
    });
    if (![200, 202].includes(res.status))
      throw Error(`IndexNow returned ${res.status}`);
    console.log("IndexNow response:", res.status);
  }
  writeFileSync(file, JSON.stringify(previous), {
    flag: mode === "--baseline" ? "wx" : "w",
  });
}
if (process.argv[1]?.endsWith("/indexnow.ts"))
  void main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
