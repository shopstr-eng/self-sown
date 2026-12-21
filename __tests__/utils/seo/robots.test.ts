import { getRobotsDirective } from "@/utils/seo/robots";

test.each(["/delete-account", "/orders", "/wallet"])(
  "%s is excluded from indexing",
  (path) => {
    expect(getRobotsDirective(path)).toBe("noindex, follow");
  }
);

test("public pages keep their default robots behavior", () => {
  expect(getRobotsDirective("/best/free-farm-ecommerce-platform")).toBeNull();
});
