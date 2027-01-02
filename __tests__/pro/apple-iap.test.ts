jest.mock("@/utils/db/pro-membership", () => ({
  applyProAppleState: jest.fn(async () => true),
  getProMembership: jest.fn(async () => null),
  grantLifetimeMembership: jest.fn(async () => undefined),
  revokeAppleLifetimeMembership: jest.fn(async () => true),
}));
jest.mock("@/utils/pro/membership", () => ({
  cancelExistingProSubscription: jest.fn(async () => undefined),
}));

const mockFetch = jest.fn();

import {
  appleTargetPriceCents,
  collectWebhookAppUserIds,
  decideAppleMembership,
  REVENUECAT_PRODUCTS,
  syncAppleMembership,
} from "@/utils/pro/apple-iap";
import * as db from "@/utils/db/pro-membership";
import { cancelExistingProSubscription } from "@/utils/pro/membership";

const PK = "b".repeat(64);
const DAY = 86_400_000;
const originalFetch = global.fetch;

function json(status: number, body: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  };
}

function mockCustomer(subs: unknown[], purchases: unknown[]) {
  mockFetch.mockImplementation(async (url: string) =>
    String(url).includes("/subscriptions")
      ? json(200, { items: subs })
      : json(200, { items: purchases })
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.REVENUECAT_SECRET_KEY = "test-revenuecat-secret";
  global.fetch = mockFetch as unknown as typeof fetch;
});

afterAll(() => {
  global.fetch = originalFetch;
  delete process.env.REVENUECAT_SECRET_KEY;
});

describe("appleTargetPriceCents", () => {
  it("grosses card prices up so the net after Apple's 30% equals the card price", () => {
    expect(appleTargetPriceCents(2100)).toBe(3000);
    expect(appleTargetPriceCents(16800)).toBe(24000);
    expect(appleTargetPriceCents(210000)).toBe(300000);
  });
});

describe("decideAppleMembership", () => {
  const now = Date.now();

  it("prefers an owned lifetime purchase over subscriptions", () => {
    const d = decideAppleMembership(
      [
        {
          product_id: REVENUECAT_PRODUCTS.monthly.id,
          current_period_ends_at: now + DAY,
          gives_access: true,
        },
      ],
      [{ product_id: REVENUECAT_PRODUCTS.lifetime.id, status: "owned" }]
    );
    expect(d.lifetime).toBe("owned");
  });

  it("flags a refunded lifetime purchase", () => {
    const d = decideAppleMembership(
      [],
      [{ product_id: REVENUECAT_PRODUCTS.lifetime.id, status: "refunded" }]
    );
    expect(d).toEqual({ lifetime: "refunded", subscription: null });
  });

  it("uses the subscription whose access runs latest", () => {
    const d = decideAppleMembership(
      [
        {
          product_id: REVENUECAT_PRODUCTS.monthly.id,
          current_period_ends_at: now + DAY,
          gives_access: true,
          auto_renewal_status: "will_renew",
        },
        {
          product_id: REVENUECAT_PRODUCTS.yearly.id,
          current_period_ends_at: now + 300 * DAY,
          gives_access: true,
          auto_renewal_status: "will_not_renew",
        },
      ],
      []
    );
    expect(d.subscription?.term).toBe("yearly");
    expect(d.subscription?.periodEnd.getTime()).toBe(now + 300 * DAY);
    expect(d.subscription?.cancelAtPeriodEnd).toBe(true);
  });

  it("cuts a refunded subscription short at ends_at", () => {
    const d = decideAppleMembership(
      [
        {
          product_id: REVENUECAT_PRODUCTS.monthly.id,
          current_period_ends_at: now + 20 * DAY,
          ends_at: now - DAY,
          gives_access: false,
        },
      ],
      []
    );
    expect(d.subscription?.periodEnd.getTime()).toBe(now - DAY);
    expect(d.subscription?.cancelAtPeriodEnd).toBe(true);
  });

  it("ignores unknown products", () => {
    const d = decideAppleMembership(
      [{ product_id: "prod_other", current_period_ends_at: now + DAY }],
      [{ product_id: "prod_other", status: "owned" }]
    );
    expect(d).toEqual({ lifetime: "none", subscription: null });
  });
});

describe("collectWebhookAppUserIds", () => {
  it("collects pubkey ids from the event and transfer lists only", () => {
    const other = "c".repeat(64);
    expect(
      collectWebhookAppUserIds({
        event: {
          app_user_id: PK,
          original_app_user_id: "$RCAnonymousID:abc",
          transferred_from: [other],
          transferred_to: [PK, "not-a-key"],
        },
      })
    ).toEqual([PK, other]);
  });

  it("returns nothing for malformed bodies", () => {
    expect(collectWebhookAppUserIds(null)).toEqual([]);
    expect(collectWebhookAppUserIds({ event: "x" })).toEqual([]);
  });
});

describe("syncAppleMembership", () => {
  it("rejects non-pubkey ids without calling RevenueCat", async () => {
    await expect(syncAppleMembership("$RCAnonymousID:1")).rejects.toThrow();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("treats an unknown RevenueCat customer as no purchases", async () => {
    mockFetch.mockResolvedValue(json(404, {}));
    await expect(syncAppleMembership(PK)).resolves.toBe("none");
    expect(db.applyProAppleState).not.toHaveBeenCalled();
  });

  it("throws on RevenueCat errors so webhooks retry", async () => {
    mockFetch.mockResolvedValue(json(500, {}));
    await expect(syncAppleMembership(PK)).rejects.toThrow(/RevenueCat/);
  });

  it.each([401, 403])(
    "throws on RevenueCat auth errors so webhooks retry (%s)",
    async (status) => {
      mockFetch.mockResolvedValue(json(status, {}));
      await expect(syncAppleMembership(PK)).rejects.toThrow(
        "lookup failed (" + status + ")"
      );
      expect(db.applyProAppleState).not.toHaveBeenCalled();
      expect(db.grantLifetimeMembership).not.toHaveBeenCalled();
    }
  );

  it("applies a successful RevenueCat subscription response", async () => {
    const end = Date.now() + 30 * DAY;
    mockCustomer(
      [
        {
          product_id: REVENUECAT_PRODUCTS.monthly.id,
          current_period_ends_at: end,
          gives_access: true,
          auto_renewal_status: "will_renew",
        },
      ],
      []
    );
    await expect(syncAppleMembership(PK)).resolves.toBe("subscription");
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(db.applyProAppleState).toHaveBeenCalled();
  });

  it("calls the RevenueCat REST API with the configured secret", async () => {
    mockCustomer([], []);
    await syncAppleMembership(PK);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("https://api.revenuecat.com/v2/projects/"),
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          Authorization: "Bearer test-revenuecat-secret",
        }),
      })
    );
  });

  it("grants lifetime and cancels any card subscription", async () => {
    mockCustomer(
      [],
      [{ product_id: REVENUECAT_PRODUCTS.lifetime.id, status: "owned" }]
    );
    await expect(syncAppleMembership(PK)).resolves.toBe("lifetime");
    expect(cancelExistingProSubscription).toHaveBeenCalledWith(PK);
    expect(db.grantLifetimeMembership).toHaveBeenCalledWith({
      pubkey: PK,
      billingMethod: "apple",
    });
  });

  it("does not re-grant an existing lifetime row", async () => {
    (db.getProMembership as jest.Mock).mockResolvedValueOnce({
      lifetime: true,
    });
    mockCustomer(
      [],
      [{ product_id: REVENUECAT_PRODUCTS.lifetime.id, status: "owned" }]
    );
    await syncAppleMembership(PK);
    expect(db.grantLifetimeMembership).not.toHaveBeenCalled();
  });

  it("writes the subscription period with the lapse timeline", async () => {
    const end = Date.now() + 30 * DAY;
    mockCustomer(
      [
        {
          product_id: REVENUECAT_PRODUCTS.monthly.id,
          current_period_ends_at: end,
          gives_access: true,
          auto_renewal_status: "will_renew",
        },
      ],
      []
    );
    await expect(syncAppleMembership(PK)).resolves.toBe("subscription");
    const args = (db.applyProAppleState as jest.Mock).mock.calls[0][0];
    expect(args.term).toBe("monthly");
    expect(args.currentPeriodEnd.getTime()).toBe(end);
    expect(args.graceUntil.getTime()).toBeGreaterThan(end);
    expect(args.readonlyUntil.getTime()).toBeGreaterThan(
      args.graceUntil.getTime()
    );
    expect(args.cancelAtPeriodEnd).toBe(false);
  });

  it("revokes an Apple lifetime that was refunded", async () => {
    mockCustomer(
      [],
      [{ product_id: REVENUECAT_PRODUCTS.lifetime.id, status: "refunded" }]
    );
    await expect(syncAppleMembership(PK)).resolves.toBe("lifetime_revoked");
    expect(db.revokeAppleLifetimeMembership).toHaveBeenCalledWith(PK);
  });
});
