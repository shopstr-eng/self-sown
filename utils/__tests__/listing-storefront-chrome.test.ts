import { loadListingStorefrontChrome } from "@/utils/listing-storefront-chrome";
import {
  fetchProfileByPubkeyFromDb,
  fetchShopProfileByPubkeyFromDb,
} from "@/utils/db/db-service";
import { getMembershipView } from "@/utils/pro/membership";

jest.mock("@/utils/db/db-service", () => ({
  fetchShopProfileByPubkeyFromDb: jest.fn(),
  fetchProfileByPubkeyFromDb: jest.fn(),
}));

jest.mock("@/utils/pro/membership", () => ({
  getMembershipView: jest.fn(),
}));

const shopMock = fetchShopProfileByPubkeyFromDb as jest.Mock;
const profileMock = fetchProfileByPubkeyFromDb as jest.Mock;
const membershipMock = getMembershipView as jest.Mock;

describe("loadListingStorefrontChrome", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    profileMock.mockResolvedValue(null);
  });

  it("returns null when the shop has no storefront", async () => {
    shopMock.mockResolvedValue({
      content: JSON.stringify({ name: "Farm" }),
    });
    await expect(loadListingStorefrontChrome("pk")).resolves.toBeNull();
  });

  it("seeds stall chrome from the shop profile", async () => {
    membershipMock.mockResolvedValue({ isPro: true });
    shopMock.mockResolvedValue({
      content: JSON.stringify({
        name: "St. John Creamery",
        ui: { picture: "https://example.com/logo.png" },
        storefront: {
          shopSlug: "st-john",
          colorScheme: {
            primary: "#FFD23F",
            secondary: "#1B2A4A",
            accent: "#3B82F6",
            background: "#FFFFFF",
            text: "#000000",
          },
          footer: { showPoweredBy: true, navLinks: undefined },
        },
      }),
    });

    await expect(loadListingStorefrontChrome("pk")).resolves.toEqual({
      shopName: "St. John Creamery",
      pictureUrl: "https://example.com/logo.png",
      storefront: {
        shopSlug: "st-john",
        colorScheme: {
          primary: "#FFD23F",
          secondary: "#1B2A4A",
          accent: "#3B82F6",
          background: "#FFFFFF",
          text: "#000000",
        },
        footer: { showPoweredBy: true },
      },
    });
  });
});
