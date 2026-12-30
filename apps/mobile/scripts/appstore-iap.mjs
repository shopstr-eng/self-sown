// Create (or finish creating) the Herd membership in-app purchases in App Store
// Connect: an auto-renewable subscription group with Herd Monthly / Herd Yearly
// and the one-time Wrangler Lifetime non-consumable. Idempotent — re-running
// skips anything that already exists, so it is safe after a partial failure.
//
// Prices are the card prices grossed up so the seller-facing net after Apple's
// 30% commission covers the card price (card / 0.7): $30/mo, $239.99/yr (Apple
// has no $240.00 point). Lifetime is not priced (Apple's $1,000 cap). The account is in the Small Business Program
// (15%), so today the net is higher; the 30% pricing is the owner's choice.
// They are set in the USA and equalized by Apple to every other territory.
//
// Apple still requires a human to (a) upload one App Review screenshot per
// product and (b) attach the products to the next app version before submitting
// — see docs/apple-review/README.md.
//
//   node scripts/appstore-iap.mjs           # create/repair everything
//   node scripts/appstore-iap.mjs status    # list what exists
import { createClient } from "./appstore-submission.mjs";

const BUNDLE_ID = process.env.ASC_BUNDLE_ID ?? "com.selfsown.mobile";
const GROUP_NAME = "Herd";
const REVIEW_NOTE =
  "Herd unlocks paid seller tools (custom storefront, email flows, shipping labels). " +
  "Open Settings → Membership in the app while signed in as a seller. " +
  "Restore purchases is on the same screen.";

export const SUBSCRIPTIONS = [
  {
    productId: "selfsown_herd_monthly",
    name: "Herd Monthly",
    period: "ONE_MONTH",
    usd: "30.00",
    description: "Herd seller tools, billed monthly",
    groupLevel: 1,
  },
  {
    productId: "selfsown_herd_yearly",
    name: "Herd Yearly",
    period: "ONE_YEAR",
    usd: "239.99", // Apple has no $240.00 point
    description: "Herd seller tools, billed yearly",
    groupLevel: 1,
  },
];

export const LIFETIME = {
  productId: "selfsown_wrangler_lifetime",
  name: "Wrangler Lifetime",
  // Unpriced for now: Apple caps one-time purchases for this account at
  // $1,000, below the lifetime price. The product is created so it can be
  // priced once Apple approves a higher price point (owner decision: keep
  // Lifetime off iPhone until then; see APPLE_LIFETIME_ENABLED in the app).
  usd: null,
  description: "Herd seller tools forever, one payment",
};

const rel = (type, id) => ({ data: { type, id } });

async function getAll(client, route) {
  const out = [];
  let next = route;
  while (next) {
    const res = await client.request("GET", next);
    out.push(...(res.data ?? []));
    const link = res.links?.next;
    next = link ? link.replace(/^https:\/\/[^/]+/, "") : null;
  }
  return out;
}

async function resolveAppId(client) {
  const res = await client.request(
    "GET",
    `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE_ID)}&limit=1`
  );
  const app = res.data?.[0];
  if (!app)
    throw new Error(`no App Store Connect app with bundle id ${BUNDLE_ID}`);
  return app.id;
}

async function allTerritories(client) {
  return (await getAll(client, "/v1/territories?limit=200")).map((t) => t.id);
}

async function findPricePoint(client, route, usd) {
  const points = await getAll(client, route);
  // Apple formats customerPrice loosely ("30.0", "24.9"), so compare numbers.
  const match = points.find(
    (p) => Number(p.attributes?.customerPrice) === Number(usd)
  );
  if (!match) throw new Error(`no USA price point of $${usd} at ${route}`);
  return match.id;
}

async function ensureGroup(client, appId) {
  const groups = await getAll(
    client,
    `/v1/apps/${appId}/subscriptionGroups?limit=50`
  );
  let group = groups.find((g) => g.attributes.referenceName === GROUP_NAME);
  if (!group) {
    group = (
      await client.request("POST", "/v1/subscriptionGroups", {
        data: {
          type: "subscriptionGroups",
          attributes: { referenceName: GROUP_NAME },
          relationships: { app: rel("apps", appId) },
        },
      })
    ).data;
    console.log(`+ subscription group ${GROUP_NAME} (${group.id})`);
  }
  const locs = await getAll(
    client,
    `/v1/subscriptionGroups/${group.id}/subscriptionGroupLocalizations?limit=50`
  );
  if (!locs.some((l) => l.attributes.locale === "en-US")) {
    await client.request("POST", "/v1/subscriptionGroupLocalizations", {
      data: {
        type: "subscriptionGroupLocalizations",
        attributes: {
          locale: "en-US",
          name: "Herd membership",
          customAppName: "Self-sown",
        },
        relationships: {
          subscriptionGroup: rel("subscriptionGroups", group.id),
        },
      },
    });
    console.log("+ group localization en-US");
  }
  return group.id;
}

async function ensureSubscription(client, groupId, spec, territories) {
  const subs = await getAll(
    client,
    `/v1/subscriptionGroups/${groupId}/subscriptions?limit=50`
  );
  let sub = subs.find((s) => s.attributes.productId === spec.productId);
  if (!sub) {
    sub = (
      await client.request("POST", "/v1/subscriptions", {
        data: {
          type: "subscriptions",
          attributes: {
            name: spec.name,
            productId: spec.productId,
            subscriptionPeriod: spec.period,
            familySharable: false,
            groupLevel: spec.groupLevel,
            reviewNote: REVIEW_NOTE,
          },
          relationships: { group: rel("subscriptionGroups", groupId) },
        },
      })
    ).data;
    console.log(`+ subscription ${spec.productId} (${sub.id})`);
  }

  const locs = await getAll(
    client,
    `/v1/subscriptions/${sub.id}/subscriptionLocalizations?limit=50`
  );
  if (!locs.some((l) => l.attributes.locale === "en-US")) {
    await client.request("POST", "/v1/subscriptionLocalizations", {
      data: {
        type: "subscriptionLocalizations",
        attributes: {
          locale: "en-US",
          name: spec.name,
          description: spec.description,
        },
        relationships: { subscription: rel("subscriptions", sub.id) },
      },
    });
    console.log(`  + localization en-US`);
  }

  try {
    await client.request(
      "GET",
      `/v1/subscriptions/${sub.id}/subscriptionAvailability`
    );
  } catch (error) {
    if (error.status !== 404) throw error;
    await client.request("POST", "/v1/subscriptionAvailabilities", {
      data: {
        type: "subscriptionAvailabilities",
        attributes: { availableInNewTerritories: true },
        relationships: {
          subscription: rel("subscriptions", sub.id),
          availableTerritories: {
            data: territories.map((id) => ({ type: "territories", id })),
          },
        },
      },
    });
    console.log(`  + availability (${territories.length} territories)`);
  }

  const existingPrices = await getAll(
    client,
    `/v1/subscriptions/${sub.id}/prices?include=territory&limit=200`
  );
  const priced = new Set(
    existingPrices
      .map((p) => p.relationships?.territory?.data?.id)
      .filter(Boolean)
  );
  const usaPoint = await findPricePoint(
    client,
    `/v1/subscriptions/${sub.id}/pricePoints?filter[territory]=USA&limit=200`,
    spec.usd
  );
  const equalized = await getAll(
    client,
    `/v1/subscriptionPricePoints/${usaPoint}/equalizations?include=territory&limit=200`
  );
  const points = [
    { id: usaPoint, territory: "USA" },
    ...equalized.map((p) => ({
      id: p.id,
      territory: p.relationships?.territory?.data?.id,
    })),
  ].filter((p) => p.territory && !priced.has(p.territory));
  for (const point of points) {
    await client.request("POST", "/v1/subscriptionPrices", {
      data: {
        type: "subscriptionPrices",
        attributes: { preserveCurrentPrice: false },
        relationships: {
          subscription: rel("subscriptions", sub.id),
          subscriptionPricePoint: rel("subscriptionPricePoints", point.id),
        },
      },
    });
  }
  if (points.length)
    console.log(
      `  + prices set in ${points.length} territories ($${spec.usd} USA)`
    );
  return sub.id;
}

async function ensureLifetime(client, appId, territories) {
  const iaps = await getAll(
    client,
    `/v1/apps/${appId}/inAppPurchasesV2?limit=50`
  );
  let iap = iaps.find((i) => i.attributes.productId === LIFETIME.productId);
  if (!iap) {
    iap = (
      await client.request("POST", "/v2/inAppPurchases", {
        data: {
          type: "inAppPurchases",
          attributes: {
            name: LIFETIME.name,
            productId: LIFETIME.productId,
            inAppPurchaseType: "NON_CONSUMABLE",
            familySharable: false,
            reviewNote: REVIEW_NOTE,
          },
          relationships: { app: rel("apps", appId) },
        },
      })
    ).data;
    console.log(`+ in-app purchase ${LIFETIME.productId} (${iap.id})`);
  }

  const locs = await getAll(
    client,
    `/v2/inAppPurchases/${iap.id}/inAppPurchaseLocalizations?limit=50`
  );
  if (!locs.some((l) => l.attributes.locale === "en-US")) {
    await client.request("POST", "/v1/inAppPurchaseLocalizations", {
      data: {
        type: "inAppPurchaseLocalizations",
        attributes: {
          locale: "en-US",
          name: LIFETIME.name,
          description: LIFETIME.description,
        },
        relationships: { inAppPurchaseV2: rel("inAppPurchases", iap.id) },
      },
    });
    console.log("  + localization en-US");
  }

  try {
    await client.request(
      "GET",
      `/v2/inAppPurchases/${iap.id}/inAppPurchaseAvailability`
    );
  } catch (error) {
    if (error.status !== 404) throw error;
    await client.request("POST", "/v1/inAppPurchaseAvailabilities", {
      data: {
        type: "inAppPurchaseAvailabilities",
        attributes: { availableInNewTerritories: true },
        relationships: {
          inAppPurchase: rel("inAppPurchases", iap.id),
          availableTerritories: {
            data: territories.map((id) => ({ type: "territories", id })),
          },
        },
      },
    });
    console.log(`  + availability (${territories.length} territories)`);
  }

  // Apple returns a schedule object even before any price is set, so check
  // for actual manual prices rather than the schedule's existence.
  const manual = await client.request(
    "GET",
    `/v1/inAppPurchasePriceSchedules/${iap.id}/manualPrices?limit=1`
  );
  const hasSchedule = (manual.data ?? []).length > 0;
  if (!hasSchedule && LIFETIME.usd) {
    const point = await findPricePoint(
      client,
      `/v2/inAppPurchases/${iap.id}/pricePoints?filter[territory]=USA&limit=200`,
      LIFETIME.usd
    );
    await client.request("POST", "/v1/inAppPurchasePriceSchedules", {
      data: {
        type: "inAppPurchasePriceSchedules",
        relationships: {
          inAppPurchase: rel("inAppPurchases", iap.id),
          baseTerritory: rel("territories", "USA"),
          manualPrices: {
            data: [{ type: "inAppPurchasePrices", id: "${usa}" }],
          },
        },
      },
      included: [
        {
          type: "inAppPurchasePrices",
          id: "${usa}",
          attributes: { startDate: null },
          relationships: {
            inAppPurchasePricePoint: rel("inAppPurchasePricePoints", point),
          },
        },
      ],
    });
    console.log(`  + price $${LIFETIME.usd} (USA base, auto-equalized)`);
  }
  return iap.id;
}

async function status(client, appId) {
  const groups = await getAll(
    client,
    `/v1/apps/${appId}/subscriptionGroups?limit=50`
  );
  for (const g of groups) {
    const subs = await getAll(
      client,
      `/v1/subscriptionGroups/${g.id}/subscriptions?limit=50`
    );
    for (const s of subs)
      console.log(
        `subscription ${s.attributes.productId}: ${s.attributes.state}`
      );
  }
  const iaps = await getAll(
    client,
    `/v1/apps/${appId}/inAppPurchasesV2?limit=50`
  );
  for (const i of iaps)
    console.log(
      `in-app purchase ${i.attributes.productId}: ${i.attributes.state}`
    );
}

async function main() {
  const client = createClient();
  const appId = await resolveAppId(client);
  if (process.argv[2] === "status") return status(client, appId);
  const territories = await allTerritories(client);
  const groupId = await ensureGroup(client, appId);
  for (const spec of SUBSCRIPTIONS) {
    await ensureSubscription(client, groupId, spec, territories);
  }
  await ensureLifetime(client, appId, territories);
  console.log("");
  await status(client, appId);
}

main().catch((error) => {
  console.error(`\n✗ ${error.message}\n`);
  process.exit(1);
});
