/** @jest-environment node */

import { isPubkeyProEntitled } from "@/utils/pro/membership";
import handler from "@/pages/api/storefront/popup-capture";
import {
  fetchShopProfileByPubkeyFromDb,
  savePopupEmailCapture,
  addDiscountCode,
  getPopupEmailCapture,
  getPopupEmailCaptureByPhone,
} from "@/utils/db/db-service";
import { sendEmail } from "@/utils/email/email-service";
import { applyRateLimit } from "@/utils/rate-limit";

// Every seller has a paid plan unless a test says otherwise.
jest.mock("@/utils/pro/membership", () => ({
  isPubkeyProEntitled: jest.fn(async () => true),
}));

jest.mock("@/utils/db/db-service", () => ({
  fetchShopProfileByPubkeyFromDb: jest.fn(),
  savePopupEmailCapture: jest.fn(),
  addDiscountCode: jest.fn(),
  getPopupEmailCapture: jest.fn(),
  getPopupEmailCaptureByPhone: jest.fn(),
}));
jest.mock("@/utils/email/email-service", () => ({
  sendEmail: jest.fn(),
}));
jest.mock("@/utils/rate-limit", () => ({
  applyRateLimit: jest.fn(() => true),
}));

const mocked = {
  fetchShopProfileByPubkeyFromDb: fetchShopProfileByPubkeyFromDb as jest.Mock,
  savePopupEmailCapture: savePopupEmailCapture as jest.Mock,
  addDiscountCode: addDiscountCode as jest.Mock,
  getPopupEmailCapture: getPopupEmailCapture as jest.Mock,
  getPopupEmailCaptureByPhone: getPopupEmailCaptureByPhone as jest.Mock,
  sendEmail: sendEmail as jest.Mock,
  applyRateLimit: applyRateLimit as jest.Mock,
};

const SELLER = "a".repeat(64);
const EMAIL = "buyer@example.com";

function makeProfileEvent(content: Record<string, unknown>) {
  return {
    id: "1".repeat(64),
    pubkey: SELLER,
    created_at: 1700000000,
    kind: 30019,
    tags: [["d", SELLER]],
    content: JSON.stringify(content),
    sig: "2".repeat(128),
  };
}

function createMockResponse() {
  const response = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(payload: unknown) {
      response.body = payload;
      return response;
    },
  };
  return response;
}

function run(body: Record<string, unknown>, method = "POST") {
  const res = createMockResponse();
  return handler({ method, body } as never, res as never).then(() => res);
}

beforeEach(() => {
  jest.clearAllMocks();
  mocked.applyRateLimit.mockResolvedValue(true);
  mocked.getPopupEmailCapture.mockResolvedValue(null);
  mocked.getPopupEmailCaptureByPhone.mockResolvedValue(null);
  mocked.addDiscountCode.mockResolvedValue(undefined);
  mocked.savePopupEmailCapture.mockResolvedValue({ isNew: true });
  mocked.sendEmail.mockResolvedValue(undefined);
  mocked.fetchShopProfileByPubkeyFromDb.mockResolvedValue(
    makeProfileEvent({
      name: "Meadow Farm",
      about: "Pasture-raised dairy",
      storefront: {
        emailPopup: {
          enabled: true,
          discountPercentage: 10,
          shippingDiscountType: "none",
        },
      },
    })
  );
});

describe("/api/storefront/popup-capture", () => {
  it("rejects non-POST methods", async () => {
    const res = await run({}, "GET");
    expect(res.statusCode).toBe(405);
    expect(mocked.addDiscountCode).not.toHaveBeenCalled();
  });

  it("rejects invalid seller pubkeys and malformed emails", async () => {
    const badSeller = await run({ sellerPubkey: "not-hex", email: EMAIL });
    expect(badSeller.statusCode).toBe(400);

    const badEmail = await run({ sellerPubkey: SELLER, email: "invalid" });
    expect(badEmail.statusCode).toBe(400);

    const longEmail = await run({
      sellerPubkey: SELLER,
      email: `${"a".repeat(250)}@example.com`,
    });
    expect(longEmail.statusCode).toBe(400);
    expect(mocked.fetchShopProfileByPubkeyFromDb).not.toHaveBeenCalled();
  });

  it("rejects with 403 when seller has no profile or popup disabled, even if attacker sends 100% off", async () => {
    mocked.fetchShopProfileByPubkeyFromDb.mockResolvedValueOnce(null);
    const missingRes = await run({
      sellerPubkey: SELLER,
      email: EMAIL,
      discountPercentage: 100,
      shippingDiscountType: "free",
    });
    expect(missingRes.statusCode).toBe(403);

    mocked.fetchShopProfileByPubkeyFromDb.mockResolvedValueOnce(
      makeProfileEvent({
        name: "Meadow Farm",
        storefront: {
          emailPopup: { enabled: false, discountPercentage: 15 },
        },
      })
    );
    const disabledRes = await run({
      sellerPubkey: SELLER,
      email: EMAIL,
      discountPercentage: 100,
      shippingDiscountType: "free",
    });
    expect(disabledRes.statusCode).toBe(403);
    expect(mocked.addDiscountCode).not.toHaveBeenCalled();
    expect(mocked.savePopupEmailCapture).not.toHaveBeenCalled();
    expect(mocked.sendEmail).not.toHaveBeenCalled();
  });

  it("ignores client-supplied discount terms and shopName, minting only the seller's configured offer", async () => {
    const res = await run({
      sellerPubkey: SELLER,
      email: `  ${EMAIL}  `,
      discountPercentage: 100,
      shippingDiscountType: "free",
      shippingDiscountValue: 999,
      shopName: "Spoofed Evil Store",
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      discountCode: expect.stringMatching(/^WELCOME[A-Z2-9]{6}$/),
      discountPercentage: 10,
      alreadyCaptured: false,
    });
    expect(mocked.addDiscountCode).toHaveBeenCalledWith(
      expect.stringMatching(/^WELCOME[A-Z2-9]{6}$/),
      SELLER,
      10,
      expect.any(Number),
      1,
      "none",
      0
    );
    expect(mocked.savePopupEmailCapture).toHaveBeenCalledWith(
      SELLER,
      EMAIL,
      null,
      expect.stringMatching(/^WELCOME[A-Z2-9]{6}$/),
      10
    );
    expect(mocked.sendEmail).toHaveBeenCalledWith(
      EMAIL,
      expect.stringContaining("Meadow Farm"),
      expect.stringContaining("Meadow Farm")
    );
    const [, subject, html] = mocked.sendEmail.mock.calls[0] as [
      string,
      string,
      string,
    ];
    expect(subject).not.toContain("Spoofed");
    expect(html).not.toContain("Spoofed");
    expect(html).toContain("<strong>10% off</strong>");
    expect(html).not.toContain("100% off");
    expect(html).not.toContain("free shipping");
  });

  it("enforces requirePhone from the seller's stored popup config", async () => {
    mocked.fetchShopProfileByPubkeyFromDb.mockResolvedValue(
      makeProfileEvent({
        name: "Meadow Farm",
        storefront: {
          emailPopup: {
            enabled: true,
            discountPercentage: 15,
            requirePhone: true,
          },
        },
      })
    );

    const noPhone = await run({
      sellerPubkey: SELLER,
      email: EMAIL,
      phone: "   ",
    });
    expect(noPhone.statusCode).toBe(400);
    expect(mocked.addDiscountCode).not.toHaveBeenCalled();

    const withPhone = await run({
      sellerPubkey: SELLER,
      email: EMAIL,
      phone: " +15551234567 ",
    });
    expect(withPhone.statusCode).toBe(200);
    expect(mocked.savePopupEmailCapture).toHaveBeenCalledWith(
      SELLER,
      EMAIL,
      "+15551234567",
      expect.any(String),
      15
    );
  });

  it("supports shipping-only free-shipping offers configured by the seller", async () => {
    mocked.fetchShopProfileByPubkeyFromDb.mockResolvedValue(
      makeProfileEvent({
        name: "Meadow Farm",
        storefront: {
          emailPopup: {
            enabled: true,
            discountPercentage: 0,
            shippingDiscountType: "free",
          },
        },
      })
    );

    const res = await run({ sellerPubkey: SELLER, email: EMAIL });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      discountCode: expect.stringMatching(/^WELCOME[A-Z2-9]{6}$/),
      discountPercentage: 0,
      alreadyCaptured: false,
    });
    expect(mocked.addDiscountCode).toHaveBeenCalledWith(
      expect.any(String),
      SELLER,
      0,
      expect.any(Number),
      1,
      "free",
      0
    );
  });

  it("offers no welcome code for a seller without a paid plan", async () => {
    jest.mocked(isPubkeyProEntitled).mockResolvedValueOnce(false);
    const res = await run({ sellerPubkey: SELLER, email: EMAIL });
    expect(res.statusCode).toBe(403);
    expect(mocked.addDiscountCode).not.toHaveBeenCalled();
  });

  it("rejects duplicate email or phone captures with 409", async () => {
    mocked.getPopupEmailCapture.mockResolvedValueOnce({
      discount_code: "WELCOME123456",
      discount_percentage: 10,
    });

    const dupEmail = await run({ sellerPubkey: SELLER, email: EMAIL });
    expect(dupEmail.statusCode).toBe(409);
    expect(mocked.addDiscountCode).not.toHaveBeenCalled();

    mocked.getPopupEmailCaptureByPhone.mockResolvedValueOnce({
      discount_code: "WELCOME123456",
      discount_percentage: 10,
    });
    const dupPhone = await run({
      sellerPubkey: SELLER,
      email: "second@example.com",
      phone: "+15551234567",
    });
    expect(dupPhone.statusCode).toBe(409);
    expect(mocked.addDiscountCode).not.toHaveBeenCalled();
  });

  it("fails closed with 403 if the seller's stored popup config offers no valid discount", async () => {
    mocked.fetchShopProfileByPubkeyFromDb.mockResolvedValue(
      makeProfileEvent({
        name: "Meadow Farm",
        storefront: {
          emailPopup: {
            enabled: true,
            discountPercentage: 0,
            shippingDiscountType: "none",
          },
        },
      })
    );

    const res = await run({
      sellerPubkey: SELLER,
      email: EMAIL,
      discountPercentage: 50,
    });
    expect(res.statusCode).toBe(403);
    expect(mocked.addDiscountCode).not.toHaveBeenCalled();
  });
});
