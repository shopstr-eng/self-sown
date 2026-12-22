import "@testing-library/jest-dom";
import { render } from "@testing-library/react";
import SellerView, {
  getServerSideProps,
} from "@/pages/marketplace/[[...npub]]";
import {
  fetchShopPubkeyBySlug,
  fetchProfilePubkeyByNameSlug,
  fetchShopProfileByPubkeyFromDb,
  fetchProductsByPubkeyFromDb,
  getShopSlugByPubkey,
} from "@/utils/db/db-service";
import { getMembershipView } from "@/utils/pro/membership";
import { resolvePlatformStallRedirect } from "@/utils/storefront/stall-custom-domain-redirect";

jest.mock(
  "@/components/home/home-feed",
  () =>
    function MockHomeFeed({ focusedPubkey }: { focusedPubkey: string }) {
      return <div data-testid="mock-home-feed" data-focused={focusedPubkey} />;
    }
);

// getServerSideProps dependencies.
jest.mock("@/utils/db/db-service", () => ({
  fetchShopProfileByPubkeyFromDb: jest.fn(),
  fetchProfilePubkeyByNameSlug: jest.fn(),
  fetchShopPubkeyBySlug: jest.fn(),
  fetchProductsByPubkeyFromDb: jest.fn(),
  getShopSlugByPubkey: jest.fn(),
}));
jest.mock("@/utils/parsers/product-parser-functions", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("@/utils/pro/membership", () => ({
  getMembershipView: jest.fn(),
}));
jest.mock("@/utils/storefront/stall-custom-domain-redirect", () => ({
  resolvePlatformStallRedirect: jest.fn(),
}));

const renderSellerView = (props: Partial<Parameters<typeof SellerView>[0]>) => {
  const setFocusedPubkey = jest.fn();
  const setSelectedSection = jest.fn();
  render(
    <SellerView
      ogMeta={{ title: "", description: "", image: "", url: "" }}
      focusedPubkey=""
      setFocusedPubkey={setFocusedPubkey}
      selectedSection=""
      setSelectedSection={setSelectedSection}
      ssrSellerName=""
      ssrSellerAbout=""
      ssrProducts={[]}
      initialFocusedPubkey=""
      {...props}
    />
  );
  return { setFocusedPubkey, setSelectedSection };
};

describe("SellerView SSR pubkey seeding", () => {
  it("seeds focusedPubkey from the SSR-resolved pubkey so the grid filters to the vendor", () => {
    const { setFocusedPubkey, setSelectedSection } = renderSellerView({
      initialFocusedPubkey: "vendor-pubkey",
    });
    expect(setFocusedPubkey).toHaveBeenCalledWith("vendor-pubkey");
    expect(setSelectedSection).toHaveBeenCalledWith("shop");
  });

  it("does not re-seed when the client focus already matches", () => {
    const { setFocusedPubkey } = renderSellerView({
      initialFocusedPubkey: "vendor-pubkey",
      focusedPubkey: "vendor-pubkey",
    });
    expect(setFocusedPubkey).not.toHaveBeenCalled();
  });

  it("does not seed on the general marketplace route", () => {
    const { setFocusedPubkey } = renderSellerView({
      initialFocusedPubkey: "",
    });
    expect(setFocusedPubkey).not.toHaveBeenCalled();
  });
});

describe("marketplace vendor SSR slug resolution", () => {
  const ctx = (slug: string) =>
    ({
      query: { npub: [slug] },
      req: { headers: {} },
      res: { headersSent: false, setHeader: jest.fn() },
    }) as unknown as Parameters<typeof getServerSideProps>[0];

  beforeEach(() => {
    jest
      .mocked(getMembershipView)
      .mockResolvedValue({ isHidden: false } as never);
    jest.mocked(resolvePlatformStallRedirect).mockResolvedValue(null);
    jest.mocked(fetchShopProfileByPubkeyFromDb).mockResolvedValue({
      content: JSON.stringify({ name: "Free Milk" }),
    } as never);
    jest.mocked(fetchProductsByPubkeyFromDb).mockResolvedValue([]);
    jest.mocked(fetchProfilePubkeyByNameSlug).mockResolvedValue(null);
  });

  it("resolves a seller by registered shop slug even when their profile-name slug differs", async () => {
    // Regression: the sitemap lists /marketplace/<shop slug>; resolving only
    // the profile-name slug 404'd sellers whose display name differs.
    jest.mocked(fetchShopPubkeyBySlug).mockResolvedValue("shop-pubkey");
    jest.mocked(getShopSlugByPubkey).mockResolvedValue("freemilk");
    const result = await getServerSideProps(ctx("freemilk"));
    expect(result).not.toHaveProperty("notFound");
    expect(result).not.toHaveProperty("redirect");
    expect((result as any).props.ogMeta.url).toBe("/stall/freemilk");
  });

  it("keeps the marketplace canonical when the platform stall redirects to a live custom domain", async () => {
    jest.mocked(fetchShopPubkeyBySlug).mockResolvedValue("shop-pubkey");
    jest.mocked(getShopSlugByPubkey).mockResolvedValue("freemilk");
    jest
      .mocked(resolvePlatformStallRedirect)
      .mockResolvedValue("https://freemilk.example");

    const result = await getServerSideProps(ctx("freemilk"));
    expect((result as any).props.ogMeta.url).toBe("/marketplace/freemilk");
  });

  it("marks the named thin seller marketplace page noindex", async () => {
    jest.mocked(fetchShopPubkeyBySlug).mockResolvedValue("shop-pubkey");
    jest.mocked(getShopSlugByPubkey).mockResolvedValue("naughtygoatco");

    const result = await getServerSideProps(ctx("naughtygoatco"));
    expect((result as any).props.noindex).toBe(true);
  });

  it("falls back to the profile-name slug when no shop slug matches", async () => {
    jest.mocked(fetchShopPubkeyBySlug).mockResolvedValue(null);
    jest.mocked(fetchProfilePubkeyByNameSlug).mockResolvedValue("name-pubkey");
    jest.mocked(getShopSlugByPubkey).mockResolvedValue("real-shop");
    const result = await getServerSideProps(ctx("display-name"));
    expect(result).toEqual({
      redirect: { destination: "/marketplace/real-shop", permanent: true },
    });
  });
});
