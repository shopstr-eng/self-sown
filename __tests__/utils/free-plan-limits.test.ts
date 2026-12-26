import { applyFreePlanLimits, type StorefrontConfig } from "@self-sown/domain";

const saved: StorefrontConfig = {
  shopSlug: "farm",
  colorScheme: {
    primary: "#111111",
    secondary: "#222222",
    accent: "#333333",
    background: "#444444",
    text: "#555555",
  },
  showCommunityPage: true,
  showWalletPage: true,
  showBlogPage: true,
  hideShopLink: true,
  neoShadows: true,
  navLayout: { transparent: true, hideOnScroll: true },
  footer: { showPoweredBy: false, showNip05: true, text: "Hi" },
};

test("keeps the free design and community page, drops the paid switches", () => {
  expect(applyFreePlanLimits(saved)).toEqual({
    shopSlug: "farm",
    colorScheme: saved.colorScheme,
    showCommunityPage: true,
    navLayout: {},
    footer: { showPoweredBy: true, text: "Hi" },
  });
});

test("leaves the saved design untouched for re-subscribing", () => {
  const copy = JSON.parse(JSON.stringify(saved));
  applyFreePlanLimits(saved);
  expect(saved).toEqual(copy);
});
