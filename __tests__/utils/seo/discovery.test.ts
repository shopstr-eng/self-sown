/** @jest-environment node */
import { fingerprint, publicPage } from "../../../scripts/indexnow";
import { indexableCommunity } from "@/utils/seo/community-index";
import { organizationSchema } from "@/components/structured-data";
import { readFileSync } from "node:fs";

test("organization and introductions agree on the marketplace", () => {
  expect(organizationSchema.legalName).toBe("Self-sown LLC");
  expect(organizationSchema.parentOrganization.name).toBe(
    "Shopstr Markets Inc."
  );
  expect(organizationSchema.foundingDate).toBe("2025");
  expect(organizationSchema.sameAs).toContain(
    "https://www.g2.com/products/self-sown/reviews"
  );
  expect(organizationSchema.sameAs).toContain(
    "https://www.crunchbase.com/organization/self-sown"
  );
  expect(organizationSchema.sameAs).toContain(
    "https://zapstore.dev/apps/com.selfsown.mobile"
  );
  for (const f of [
    "public/llms.txt",
    "public/llms-full.txt",
    "pages/about/index.tsx",
    "utils/geo/page-content.ts",
  ])
    expect(readFileSync(f, "utf8").replace(/\s+/g, " ")).toContain(
      "local food and artisan goods marketplace at self-sown.com"
    );
});
test("community eligibility looks at server-visible copy", () => {
  for (const description of [
    "",
    "CAFD Crew",
    "Coming soon...",
    "test test test",
  ])
    expect(indexableCommunity({ name: "CAFD Crew", description })).toBe(false);
  expect(
    indexableCommunity({
      name: "Farm Community",
      description:
        "Calf at Foot Dairy enjoyers meet to share local food, farm updates, seasonal events, and practical ways to support nearby producers.",
    })
  ).toBe(true);
  expect(
    indexableCommunity({
      name: "CAFD Crew",
      description: "Calf at Foot Dairy enjoyers",
    })
  ).toBe(false);
  for (const name of ["CAFD Crew", "naughties' garden", "Milk Market Maxis"]) {
    expect(
      indexableCommunity({
        name,
        description:
          "This is a detailed community description with enough text to otherwise qualify for indexing.",
      })
    ).toBe(false);
  }
});
const url = "https://self-sown.com/about";
test.each([
  "/orders",
  "/wallet",
  "/delete-account",
  "//other.com",
  "/about?test",
  "/about#frag",
  "/a/../about",
  "https://other.example",
])("rejects unsafe or utility path %s", (p) =>
  expect(() => publicPage(p, new Set(["https://self-sown.com" + p]))).toThrow()
);
test("requires canonical public content, ignores script churn", () => {
  const html = `<title>About</title><link rel="canonical" href="${url}"><body>About us</body>`;
  expect(publicPage("/about", new Set([url]))).toBe(url);
  expect(() => publicPage("/about", new Set())).toThrow();
  expect(fingerprint(url, html)).toEqual(
    fingerprint(url, html + "<script>change</script>")
  );
  expect(fingerprint(url, html)).not.toEqual(fingerprint(url, html + "more"));
  expect(() =>
    fingerprint(url, html + '<meta name="robots" content="noindex">')
  ).toThrow();
  expect(() =>
    fingerprint(url, html.replace(url, "https://other.example/"))
  ).toThrow();
});
