import { readFileSync } from "fs";
import { join } from "path";

const read = (path: string) =>
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal -- The joined path is built from repository files, test fixtures, or a hex cache key, not request input.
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

  it("covers the questionnaire's sensitive content in both representations", () => {
    for (const phrase of [
      "sexual or sexually suggestive material",
      "violent material",
      "minor profanity",
      "moderate or strong swearing",
      "sexual expletives",
      "hateful or discriminatory language",
      "illegal or recreational drugs",
      "controlled substances",
      "age-restricted products or activities",
      "alcohol",
      "tobacco",
      "firearms",
      "gambling",
      "suicide, self-harm",
      "seller-created catalog content as well as other user contributions",
      "linked or embedded material",
      "not a person's sexual orientation, gender identity",
    ]) {
      expect(terms).toContain(phrase);
      expect(agentSummary).toContain(phrase);
    }
    expect(terms).not.toContain("newsworthy");
    expect(
      agentSummary.slice(
        agentSummary.indexOf('"/terms":'),
        agentSummary.indexOf('"/privacy":')
      )
    ).not.toContain("newsworthy");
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
