/** @jest-environment node */

/**
 * Stall pages load the shop profile and kind-0 profile in parallel. Each
 * read used to hold a pooled client while content moderation checked out a
 * second client from the same pool. With Vercel's pool max of 2, two
 * concurrent profile reads exhaust the pool and wait until the 20s
 * connection timeout.
 *
 * This test uses a 2-connection semaphore pool and a moderation stub that
 * itself checks out a client — the same nested-checkout shape as the
 * production moderation decision store.
 */

type MockClient = {
  query: jest.Mock;
  release: jest.Mock;
};

const POOL_MAX = 2;
const CONNECT_TIMEOUT_MS = 1500;

const mockState = {
  available: POOL_MAX,
  waiters: [] as Array<{
    resolve: (client: MockClient) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>,
  checkedOut: 0,
  maxCheckedOut: 0,
  shopRow: {
    id: "shop-event",
    pubkey: "a".repeat(64),
    created_at: 1,
    kind: 30019,
    tags: [],
    content: JSON.stringify({ name: "Naughty Goat" }),
    sig: "sig",
  },
  profileRow: {
    id: "profile-event",
    pubkey: "a".repeat(64),
    created_at: 1,
    kind: 0,
    tags: [],
    content: JSON.stringify({ name: "Naughty Goat" }),
    sig: "sig",
  },
};

function sqlText(query: unknown): string {
  if (typeof query === "string") return query;
  if (query && typeof query === "object" && "text" in query) {
    return String((query as { text: unknown }).text ?? "");
  }
  return "";
}

function makeClient(): MockClient {
  const client: MockClient = {
    query: jest.fn(async (query: unknown) => {
      const sql = sqlText(query);
      if (sql.includes("FROM schema_bootstrap")) {
        return { rows: [{ version: 20270103 }], rowCount: 1 };
      }
      if (sql.includes("FROM profile_events") && sql.includes("kind = 30019")) {
        return { rows: [mockState.shopRow], rowCount: 1 };
      }
      if (sql.includes("FROM profile_events") && sql.includes("kind = 0")) {
        return { rows: [mockState.profileRow], rowCount: 1 };
      }
      if (sql.includes("FROM pro_settings")) {
        return { rows: [{ value: "done" }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }),
    release: jest.fn(() => {
      mockState.checkedOut = Math.max(0, mockState.checkedOut - 1);
      mockState.available += 1;
      const next = mockState.waiters.shift();
      if (!next) return;
      clearTimeout(next.timer);
      mockState.available -= 1;
      mockState.checkedOut += 1;
      mockState.maxCheckedOut = Math.max(
        mockState.maxCheckedOut,
        mockState.checkedOut
      );
      next.resolve(makeClient());
    }),
  };
  return client;
}

async function connectWithLimit(): Promise<MockClient> {
  if (mockState.available > 0) {
    mockState.available -= 1;
    mockState.checkedOut += 1;
    mockState.maxCheckedOut = Math.max(
      mockState.maxCheckedOut,
      mockState.checkedOut
    );
    return makeClient();
  }
  return new Promise<MockClient>((resolve, reject) => {
    const timer = setTimeout(() => {
      mockState.waiters = mockState.waiters.filter((w) => w.timer !== timer);
      reject(new Error("timeout exceeded when trying to connect"));
    }, CONNECT_TIMEOUT_MS);
    mockState.waiters.push({ resolve, reject, timer });
  });
}

jest.mock("pg", () => ({
  Pool: jest.fn(() => ({
    connect: jest.fn(() => connectWithLimit()),
    query: jest.fn(async (query: unknown) => {
      const client = await connectWithLimit();
      try {
        return await client.query(query);
      } finally {
        client.release();
      }
    }),
    on: jest.fn(),
    end: jest.fn(async () => {}),
  })),
}));

jest.mock("@/utils/server/content-moderation", () => ({
  assertPublicEventAllowed: jest.fn(async () => undefined),
  filterAllowedPublicEvents: jest.fn(async (events: unknown[]) => events),
  assessPublicEvent: jest.fn(async () => {
    const { getDbPool } = await import("@/utils/db/db-service");
    const client = await getDbPool().connect();
    try {
      await client.query(
        "SELECT key FROM content_moderation_decisions WHERE key = $1",
        ["stall-deadlock"]
      );
      return true;
    } finally {
      client.release();
    }
  }),
  setModerationDecisionStore: jest.fn(),
  MARKETPLACE_LIST_DEADLINE_MS: 4000,
}));

process.env.DATABASE_URL ||= "postgres://mock@127.0.0.1/mock";

describe("stall page parallel profile reads on a 2-connection pool", () => {
  beforeEach(() => {
    mockState.available = POOL_MAX;
    mockState.waiters = [];
    mockState.checkedOut = 0;
    mockState.maxCheckedOut = 0;
  });

  it("completes the stall's two profile reads without a pool deadlock", async () => {
    const db = await import("@/utils/db/db-service");
    await db.ensureTablesInitialized();

    const started = Date.now();
    const [shop, profile] = await Promise.all([
      db.fetchShopProfileByPubkeyFromDb(mockState.shopRow.pubkey),
      db.fetchProfileByPubkeyFromDb(mockState.profileRow.pubkey),
    ]);
    const elapsedMs = Date.now() - started;

    // Surface timing in CI logs so the PR can quote before/after evidence.
    console.log(
      `stall-pool-deadlock elapsedMs=${elapsedMs} maxCheckedOut=${mockState.maxCheckedOut}`
    );

    expect(shop?.id).toBe("shop-event");
    expect(profile?.id).toBe("profile-event");
    expect(elapsedMs).toBeLessThan(CONNECT_TIMEOUT_MS);
    await db.closeDbPool();
  }, 10000);
});
