/** @jest-environment node */

// Grok Bot merchant program: public discovery files must welcome the shopping
// agent and publish the official Web Bot Auth identity from
// https://grok.com/bot-shopping-partner. Official docs say the User-Agent is
// ordinary Chrome, so these surfaces identify Grok Bot by Signature-Agent
// rather than a robots.txt User-Agent group.

import { readFileSync } from "fs";
import { join } from "path";
import {
  buildStallAgentsTxt,
  buildStallRobotsTxt,
  type StallContentInput,
} from "@/utils/geo/stall-content";
import { SITE_URL } from "@/utils/site-url";

const SIGNATURE_AGENT = "https://cursorusercontent.com";
const KEY_DIRECTORY =
  "https://cursorusercontent.com/.well-known/http-message-signatures-directory";

function readPublic(name: string): string {
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- The joined path is built from repository files, test fixtures, or a hex cache key, not request input.
  return readFileSync(join(process.cwd(), "public", name), "utf8");
}

const stallInput: StallContentInput = {
  shopName: "Green Pastures",
  about: "Local raw dairy.",
  image: "",
  slug: "green-pastures",
  siteUrl: `${SITE_URL}/stall/green-pastures`,
  isCustomDomain: false,
  products: [],
  blogPosts: [],
};

describe("Grok Bot merchant allowlisting", () => {
  it.each(["robots.txt", "agents.txt", "llms.txt", "llms-full.txt"])(
    "%s names the official Signature-Agent and key directory",
    (name) => {
      const contents = readPublic(name);
      expect(contents).toContain("Grok Bot");
      expect(contents).toContain(SIGNATURE_AGENT);
      expect(contents).toContain(KEY_DIRECTORY);
    }
  );

  it("robots.txt keeps the shared private-path exclusions and does not invent a User-Agent token", () => {
    const robots = readPublic("robots.txt");
    expect(robots).toContain("Disallow: /settings/");
    expect(robots).toContain("Disallow: /onboarding/");
    expect(robots).toContain("Disallow: /auth/");
    expect(robots).toContain("Disallow: /wallet/");
    expect(robots).not.toMatch(/^User-agent:\s*Grok/im);
    expect(robots).toMatch(/do not match on User-Agent/i);
  });

  it("agents.txt and llms.txt say new shops appear on the public catalog automatically", () => {
    expect(readPublic("agents.txt")).toMatch(/automatically/i);
    expect(readPublic("llms.txt")).toContain("https://self-sown.com/rss.xml");
    expect(readPublic("llms.txt")).toMatch(/automatically/i);
  });

  it("stall robots.txt and agents.txt welcome Grok Bot with the same identity", () => {
    const robots = buildStallRobotsTxt(stallInput);
    const agents = buildStallAgentsTxt(stallInput);
    expect(robots).toContain("Grok Bot");
    expect(robots).toContain(SIGNATURE_AGENT);
    expect(robots).toContain(KEY_DIRECTORY);
    expect(agents).toContain("Grok Bot");
    expect(agents).toContain(SIGNATURE_AGENT);
    expect(agents).toContain(KEY_DIRECTORY);
  });
});
