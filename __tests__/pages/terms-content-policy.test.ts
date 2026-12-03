import { readFileSync } from "fs";
import { join } from "path";

const read = (path: string) =>
  readFileSync(join(process.cwd(), path), "utf8").toLowerCase();

describe("commerce-first Terms content policy", () => {
  const terms = read("pages/terms/index.tsx");
  const agentSummary = read("utils/geo/page-content.ts");

  it("states the commerce purpose and expressly prohibits adult content", () => {
    for (const phrase of [
      "peer-to-peer commerce platform for local food and artisan goods",
      "not an adult-content",
      "nudity, pornography, sexually explicit material",
      "sexual content involving minors",
      "unlawful activity, transactions, goods, or services",
    ]) {
      expect(terms).toContain(phrase);
      expect(agentSummary).toContain(phrase);
    }
  });

  it("prohibits graphic violence outside a newsworthy context", () => {
    expect(terms).toContain(
      "graphic depictions of real-world violence, gore, or abuse"
    );
    expect(terms).toContain("bona fide newsworthy or public-interest context");
    expect(agentSummary).toContain(
      "graphic real-world violence outside a bona fide newsworthy"
    );
  });

  it("preserves the limit on removing content from independent relays", () => {
    expect(terms).toContain(
      "cannot guarantee removal of an original event or copies from independent nostr relays"
    );
    expect(agentSummary).toContain(
      "cannot guarantee removal of original events or copies from independent relays"
    );
  });
});
