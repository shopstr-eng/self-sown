/**
 * @jest-environment node
 */

jest.setTimeout(180000);

// These tests exercise database behavior, not the public-content classifier.
// Keep model/API availability out of the database test fixtures.
jest.mock("@/utils/server/content-moderation", () => ({
  assertPublicEventAllowed: jest.fn(async () => undefined),
  filterAllowedPublicEvents: jest.fn(async (events: unknown[]) => events),
  assessPublicEvent: jest.fn(async () => true),
  setModerationDecisionStore: jest.fn(),
}));

import {
  getTableForKind,
  shouldKeepOnlyLatest,
  isReviewEvent,
  buildReviewDTagFilter,
  profileNameToSlug,
} from "../db-service";
import type { NostrEvent } from "../../types/types";

type DbServiceModule = typeof import("../db-service");

async function withPostgresTestContainer<T>(
  callback: (databaseUrl: string) => Promise<T>
): Promise<T> {
  const { PostgreSqlContainer } = await import("@testcontainers/postgresql");

  const container = await new PostgreSqlContainer("postgres:15-alpine")
    .withDatabase("shopstr")
    .withUsername("shopstr")
    .withPassword("shopstr")
    .start();

  try {
    const host = container.getHost();
    const port = container.getMappedPort(5432);
    const databaseUrl = `postgres://shopstr:shopstr@${host}:${port}/shopstr`;
    return await callback(databaseUrl);
  } finally {
    await container.stop();
  }
}

async function withPostgresDbService<T>(
  callback: (db: DbServiceModule) => Promise<T>
): Promise<T> {
  return withPostgresTestContainer(async (databaseUrl) => {
    const prev = process.env.DATABASE_URL;
    process.env.DATABASE_URL = databaseUrl;

    try {
      let result: T | undefined;
      await jest.isolateModulesAsync(async () => {
        jest.resetModules();
        jest.unmock("pg");
        const db = await import("../db-service");

        try {
          result = await callback(db);
        } finally {
          await db.closeDbPool();
        }
      });

      return result as T;
    } finally {
      process.env.DATABASE_URL = prev;
    }
  });
}

async function waitForTables(
  db: DbServiceModule,
  tableNames: string[]
): Promise<void> {
  const deadline = Date.now() + 10000;
  const pool = db.getDbPool();

  while (Date.now() < deadline) {
    const client = await pool.connect();
    try {
      const result = await client.query<{ tablename: string }>(
        `SELECT tablename
         FROM pg_tables
         WHERE schemaname = 'public'
           AND tablename = ANY($1::text[])`,
        [tableNames]
      );

      if (result.rows.length === tableNames.length) {
        return;
      }
    } finally {
      client.release();
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(`Timed out waiting for tables: ${tableNames.join(", ")}`);
}

function productEvent(overrides: Partial<NostrEvent>): NostrEvent {
  return {
    id: "product-event",
    pubkey: "seller",
    created_at: 1,
    kind: 30402,
    tags: [],
    content: "content",
    sig: "sig",
    ...overrides,
  };
}

function latestOnlyEvent(overrides: Partial<NostrEvent>): NostrEvent {
  return {
    id: "latest-only-event",
    pubkey: "latest-owner",
    created_at: 1,
    kind: 17375,
    tags: [],
    content: "content",
    sig: "sig",
    ...overrides,
  };
}

function reviewEvent(overrides: Partial<NostrEvent>): NostrEvent {
  return {
    id: "review-event",
    pubkey: "review-owner",
    created_at: 1,
    kind: 31555,
    tags: [["d", "listing-1"]],
    content: "content",
    sig: "sig",
    ...overrides,
  };
}

describe("db-service helpers", () => {
  test("getTableForKind maps known kinds and returns null for unknown", () => {
    expect(getTableForKind(30402)).toBe("product_events");
    expect(getTableForKind(31555)).toBe("review_events");
    expect(getTableForKind(1059)).toBe("message_events");
    expect(getTableForKind(0)).toBe("profile_events");
    expect(getTableForKind(999999)).toBeNull();
  });

  const maybeItTc = process.env.RUN_TESTCONTAINERS === "1" ? test : test.skip;

  maybeItTc("testcontainers: initialize + failed publish flow", async () => {
    // Dynamically import Testcontainers so tests still run if the package isn't installed
    const { PostgreSqlContainer } = await import("@testcontainers/postgresql");

    const container = await new PostgreSqlContainer("postgres:15-alpine")
      .withDatabase("shopstr")
      .withUsername("shopstr")
      .withPassword("shopstr")
      .start();

    try {
      const host = container.getHost();
      const port = container.getMappedPort(5432);
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = `postgres://shopstr:shopstr@${host}:${port}/shopstr`;

      try {
        const { Pool } = await import("pg");
        const prepPool = new Pool({
          connectionString: process.env.DATABASE_URL,
        });
        const client = await prepPool.connect();
        try {
          // Use the inline ensure function exported from db-service to prepare table
          const dbSvc = await import("../db-service");
          await dbSvc.ensureFailedRelayPublishesTable(client);
        } finally {
          client.release();
          await prepPool.end();
        }

        const db = await import("../db-service");

        const event: NostrEvent = {
          id: `tc-${Date.now()}`,
          pubkey: "owner-tc",
          created_at: Math.floor(Date.now() / 1000),
          kind: 0,
          tags: [],
          content: "x",
          sig: "s",
        };

        const inserted = await db.trackFailedRelayPublishRecord({
          eventId: event.id,
          ownerPubkey: "owner-tc",
          event,
          relays: ["tc-relay"],
        });
        expect(inserted).toBe(true);

        const rows = await db.getFailedRelayPublishesForOwner("owner-tc");
        expect(rows.length).toBeGreaterThanOrEqual(1);
        expect(rows.some((r) => r?.eventId === event.id)).toBe(true);

        await db.closeDbPool();
      } finally {
        process.env.DATABASE_URL = prev;
      }
    } finally {
      await container.stop();
    }
  });

  test("shouldKeepOnlyLatest returns true for configured kinds", () => {
    const trueKinds = [17375, 37375, 10002, 10063, 0, 30019, 34550];
    for (const k of trueKinds) {
      expect(shouldKeepOnlyLatest(k)).toBe(true);
    }

    expect(shouldKeepOnlyLatest(30402)).toBe(false);
    expect(shouldKeepOnlyLatest(31555)).toBe(false);
  });

  test("isReviewEvent identifies review kind", () => {
    expect(isReviewEvent(31555)).toBe(true);
    expect(isReviewEvent(30402)).toBe(false);
  });

  test("buildReviewDTagFilter returns JSON array filter for d tag", () => {
    const json = buildReviewDTagFilter("my-d-tag");
    expect(json).toBe(JSON.stringify([["d", "my-d-tag"]]));
  });

  test("profileNameToSlug sanitizes and slugifies names", () => {
    expect(profileNameToSlug("")).toBe("");
    expect(profileNameToSlug("   Hello   World  ")).toBe("Hello-World");
    expect(profileNameToSlug("Shop #1 / Best!!")).toBe("Shop-1-Best");
    expect(profileNameToSlug("--Leading and trailing--")).toBe(
      "Leading-and-trailing"
    );
    expect(profileNameToSlug("Multiple   spaces")).toBe("Multiple-spaces");
    // Removes many special characters
    expect(profileNameToSlug("Name@with*weird^chars%and+symbols")).toBe(
      "Namewithweirdcharsandsymbols"
    );
  });

  test("profileNameToSlug returns empty for only-special-chars names", () => {
    expect(profileNameToSlug("!!!@@@###")).toBe("");
  });

  test("cacheEvents short-circuits on empty input (no DB calls)", async () => {
    await jest.isolateModulesAsync(async () => {
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgres://test@localhost/testdb";
      try {
        let connectCalled = false;
        const pool = {
          connect: jest.fn(async () => {
            connectCalled = true;
            return { query: jest.fn(), release: jest.fn() };
          }),
          on: jest.fn(),
        } as any;

        jest.doMock("pg", () => ({
          Pool: class {
            constructor() {
              return pool;
            }
          },
        }));

        const mod = await import("../db-service");
        await mod.cacheEvents([]);
        expect(connectCalled).toBe(false);
      } finally {
        process.env.DATABASE_URL = prev;
      }
    });
  });

  test("cacheEvent returns early for unknown kind (no DB calls)", async () => {
    await jest.isolateModulesAsync(async () => {
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgres://test@localhost/testdb";
      try {
        let connectCalled = false;
        const pool = {
          connect: jest.fn(async () => {
            connectCalled = true;
            return { query: jest.fn(), release: jest.fn() };
          }),
          on: jest.fn(),
        } as any;

        jest.doMock("pg", () => ({
          Pool: class {
            constructor() {
              return pool;
            }
          },
        }));

        const mod = await import("../db-service");
        await mod.cacheEvent({
          id: "e1",
          pubkey: "p1",
          created_at: Date.now(),
          kind: 999999,
          tags: [],
          content: "x",
          sig: "s",
        } as any);
        expect(connectCalled).toBe(false);
      } finally {
        process.env.DATABASE_URL = prev;
      }
    });
  });

  test("seller product fetch waits for table initialization", async () => {
    await jest.isolateModulesAsync(async () => {
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgres://test@localhost/testdb";
      const queries: string[] = [];
      const client = {
        query: jest.fn(async (query: string | { text?: string }) => {
          const text = typeof query === "string" ? query : (query.text ?? "");
          queries.push(text);
          return { rows: [], rowCount: 0 };
        }),
        release: jest.fn(),
      };
      const pool = {
        connect: jest.fn(async () => client),
        on: jest.fn(),
        end: jest.fn(async () => undefined),
      };

      try {
        jest.doMock("pg", () => ({
          Pool: class {
            constructor() {
              return pool;
            }
          },
        }));
        const mod = await import("../db-service");
        await mod.fetchProductsByPubkeyFromDb("seller-pubkey");

        const initializationIndex = queries.findIndex((query) =>
          query.includes("CREATE TABLE IF NOT EXISTS product_events")
        );
        const sellerFetchIndex = queries.findIndex((query) =>
          query.includes("WHERE p.kind = 30402 AND p.pubkey = $1")
        );
        expect(initializationIndex).toBeGreaterThanOrEqual(0);
        expect(sellerFetchIndex).toBeGreaterThan(initializationIndex);
        await mod.closeDbPool();
      } finally {
        process.env.DATABASE_URL = prev;
      }
    });
  });

  test("cacheEvent upserts regular events with ON CONFLICT", async () => {
    await jest.isolateModulesAsync(async () => {
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgres://test@localhost/testdb";

      let mod: typeof import("../db-service") | undefined;

      try {
        const queries: Array<string | { text?: string }> = [];
        const client = {
          query: jest.fn(async (q: any) => {
            queries.push(q);
            return { rows: [], rowCount: 1 };
          }),
          release: jest.fn(),
        } as any;

        const pool = {
          connect: jest.fn(async () => client),
          on: jest.fn(),
          end: jest.fn(async () => undefined),
        } as any;

        jest.doMock("pg", () => ({
          Pool: class {
            constructor() {
              return pool;
            }
          },
        }));

        mod = await import("../db-service");

        const event = {
          id: "regular-1",
          pubkey: "seller-1",
          created_at: 123,
          kind: 30402,
          tags: [["d", "listing-1"]],
          content: "regular content",
          sig: "regular-sig",
        } as NostrEvent;

        await mod.cacheEvent(event);

        expect(pool.connect).toHaveBeenCalled();
        expect(
          queries.some(
            (query) =>
              typeof query === "object" &&
              typeof query.text === "string" &&
              query.text.includes("ON CONFLICT (id) DO UPDATE SET")
          )
        ).toBe(true);
        expect(client.query).toHaveBeenCalledWith(
          expect.objectContaining({
            text: expect.stringContaining("INSERT INTO product_events"),
          })
        );
      } finally {
        if (mod) {
          await mod.closeDbPool();
        }
        process.env.DATABASE_URL = prev;
      }
    });
  });

  test("cacheEvents retries once after a synthetic deadlock and then succeeds", async () => {
    await jest.isolateModulesAsync(async () => {
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgres://test@localhost/testdb";

      let mod: typeof import("../db-service") | undefined;
      let insertAttempts = 0;

      try {
        const client = {
          query: jest.fn(async (q: any) => {
            const text = typeof q === "string" ? q : q.text || q;

            if (text === "BEGIN" || text === "COMMIT" || text === "ROLLBACK") {
              return { rows: [], rowCount: 1 };
            }

            if (
              typeof text === "string" &&
              text.includes("INSERT INTO product_events")
            ) {
              insertAttempts += 1;
              if (insertAttempts === 1) {
                const error = new Error("synthetic deadlock") as Error & {
                  code: string;
                };
                error.code = "40P01";
                throw error;
              }
            }

            return { rows: [], rowCount: 1 };
          }),
          release: jest.fn(),
        } as any;

        const pool = {
          connect: jest.fn(async () => client),
          on: jest.fn(),
          end: jest.fn(async () => undefined),
        } as any;

        jest.doMock("pg", () => ({
          Pool: class {
            constructor() {
              return pool;
            }
          },
        }));

        mod = await import("../db-service");

        await mod.cacheEvents([
          productEvent({
            id: "retry-product-1",
            pubkey: "retry-seller",
            created_at: 10,
          }),
        ]);

        // Connect breakdown: 1 for the initializeTables DDL batch, 1 for the
        // post-commit name_slug backfill, then 1 per cacheEventsTransaction
        // attempt (synthetic deadlock + retry). The mock pool has no `query`,
        // so ensureRegulationsVectorSupport no-ops without connecting.
        expect(pool.connect).toHaveBeenCalledTimes(4);
        expect(insertAttempts).toBe(2);
      } finally {
        if (mod) {
          await mod.closeDbPool();
        }
        process.env.DATABASE_URL = prev;
      }
    });
  });

  test("cacheEvents groups events and runs transaction (calls BEGIN)", async () => {
    // Use isolated module loading so we can mock 'pg.Pool' before the module is imported
    const queries: string[] = [];
    const client = {
      query: jest.fn(async (q: any) => {
        const text = typeof q === "string" ? q : q.text || "";
        queries.push(text.trim().split("\n")[0]);
        return { rows: [], rowCount: 1 };
      }),
      release: jest.fn(),
      on: jest.fn(),
    } as any;

    const pool = {
      connect: jest.fn(async () => client),
      on: jest.fn(),
    } as any;

    await jest.isolateModulesAsync(async () => {
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgres://test@localhost/testdb";
      try {
        jest.doMock("pg", () => ({
          Pool: class {
            constructor() {
              return pool;
            }
          },
        }));
        const mod = await import("../db-service");

        const events = [
          {
            id: "a1",
            pubkey: "u1",
            created_at: 1,
            kind: 17375,
            tags: [],
            content: "",
            sig: "",
          },
          {
            id: "r1",
            pubkey: "u1",
            created_at: 2,
            kind: 31555,
            tags: [["d", "prod1"]],
            content: "",
            sig: "",
          },
          {
            id: "p1",
            pubkey: "u2",
            created_at: 3,
            kind: 30402,
            tags: [],
            content: "",
            sig: "",
          },
        ];

        await mod.cacheEvents(events as any[]);

        // Expect that a transaction was started
        expect(queries.some((q) => /BEGIN/i.test(q))).toBe(true);
        expect(queries.some((q) => /COMMIT/i.test(q))).toBe(true);
      } finally {
        process.env.DATABASE_URL = prev;
      }
    });
  });

  test("cacheEvents uses set-based statements (round trips independent of batch size)", async () => {
    const countStatementsForBatch = async (
      eventCount: number
    ): Promise<{ inserts: number; deletes: number }> => {
      let inserts = 0;
      let deletes = 0;
      const client = {
        query: jest.fn(async (q: any) => {
          const text = typeof q === "string" ? q : q.text || "";
          if (/INSERT INTO .*\n?.*ON CONFLICT \(id\) DO UPDATE/i.test(text))
            inserts += 1;
          if (/DELETE FROM .*\n?.*USING \(VALUES/i.test(text)) deletes += 1;
          return { rows: [], rowCount: 1 };
        }),
        release: jest.fn(),
      } as any;

      const pool = {
        connect: jest.fn(async () => client),
        on: jest.fn(),
        query: jest.fn(async () => ({ rows: [], rowCount: 1 })),
        end: jest.fn(async () => undefined),
      } as any;

      await jest.isolateModulesAsync(async () => {
        const prev = process.env.DATABASE_URL;
        process.env.DATABASE_URL = "postgres://test@localhost/testdb";
        try {
          jest.doMock("pg", () => ({
            Pool: class {
              constructor() {
                return pool;
              }
            },
          }));
          const mod = await import("../db-service");

          const events: NostrEvent[] = [];
          for (let i = 0; i < eventCount; i++) {
            events.push(
              {
                id: `reg-${i}`,
                pubkey: `seller-${i}`,
                created_at: i + 1,
                kind: 30402,
                tags: [["d", `listing-${i}`]],
                content: "",
                sig: "sig",
              },
              {
                id: `wallet-${i}`,
                pubkey: `seller-${i}`,
                created_at: i + 1,
                kind: 17375,
                tags: [],
                content: "",
                sig: "sig",
              },
              {
                id: `review-${i}`,
                pubkey: `seller-${i}`,
                created_at: i + 1,
                kind: 31555,
                tags: [["d", `product-${i}`]],
                content: "",
                sig: "sig",
              }
            );
          }

          await mod.cacheEvents(events);
          await mod.closeDbPool();
        } finally {
          process.env.DATABASE_URL = prev;
        }
      });

      return { inserts, deletes };
    };

    const small = await countStatementsForBatch(5);
    const large = await countStatementsForBatch(50);

    // One upsert per event class per table, one delete per latest-only class
    // and review class — none of this scales with the number of events.
    expect(small).toEqual(large);
    expect(large.inserts).toBeLessThanOrEqual(3);
    expect(large.deletes).toBeLessThanOrEqual(2);
  });

  describe("getDbPool / closeDbPool (unit)", () => {
    test("getDbPool constructs pg.Pool and closeDbPool ends it", async () => {
      await jest.isolateModulesAsync(async () => {
        const prev = process.env.DATABASE_URL;
        process.env.DATABASE_URL = "postgres://test@127.0.0.1:55432/testdb";
        try {
          let constructed = false;
          const client = {
            query: jest.fn(async () => ({ rows: [], rowCount: 1 })),
            release: jest.fn(),
          };
          class FakePool {
            opts: any;
            ended = false;
            constructor(opts: any) {
              constructed = true;
              this.opts = opts;
            }
            async connect() {
              return client;
            }
            on() {
              return;
            }
            async end() {
              this.ended = true;
            }
          }

          jest.doMock("pg", () => ({ Pool: FakePool }));

          const mod = await import("../db-service");
          const pool = mod.getDbPool();
          expect(constructed).toBe(true);
          expect(pool).toBeInstanceOf(FakePool);
          expect((pool as unknown as FakePool).opts.connectionString).toBe(
            process.env.DATABASE_URL
          );

          // close should call end() and allow recreation on next getDbPool
          await mod.closeDbPool();

          const pool2 = mod.getDbPool();
          expect(pool2).toBeInstanceOf(FakePool);
        } finally {
          process.env.DATABASE_URL = prev;
        }
      });
    });

    test("deleteCachedEvent issues DELETE for known kind and is no-op for unknown kind", async () => {
      const prev = process.env.DATABASE_URL;
      try {
        // First: known kind, ensure DELETE is issued
        await jest.isolateModulesAsync(async () => {
          process.env.DATABASE_URL = "postgres://test@localhost/testdb";

          const client = {
            query: jest.fn(async () => ({ rowCount: 1 })),
            release: jest.fn(),
          } as any;

          const pool = {
            connect: jest.fn(async () => client),
            on: jest.fn(),
          } as any;

          jest.doMock("pg", () => ({
            Pool: class {
              constructor() {
                return pool;
              }
            },
          }));

          const mod = await import("../db-service");
          await mod.deleteCachedEvent("evt-123", 30402);
          expect(pool.connect).toHaveBeenCalled();
          expect(client.query).toHaveBeenCalledWith(
            expect.stringContaining("DELETE FROM product_events"),
            ["evt-123"]
          );
        });

        // Second: unknown kind should not call DB (fresh module to avoid init side-effects)
        await jest.isolateModulesAsync(async () => {
          process.env.DATABASE_URL = "postgres://test@localhost/testdb";

          const client2 = {
            query: jest.fn(async () => ({ rowCount: 1 })),
            release: jest.fn(),
          } as any;

          const pool2 = {
            connect: jest.fn(async () => client2),
            on: jest.fn(),
          } as any;

          jest.doMock("pg", () => ({
            Pool: class {
              constructor() {
                return pool2;
              }
            },
          }));

          const mod2 = await import("../db-service");
          await mod2.deleteCachedEvent("evt-999", 999999);
          expect(pool2.connect).not.toHaveBeenCalled();
          expect(client2.query).not.toHaveBeenCalled();
        });
      } finally {
        process.env.DATABASE_URL = prev;
      }
    });

    test("getOrderStatuses scopes authenticated reads to owned message rows", async () => {
      await jest.isolateModulesAsync(async () => {
        const previousDatabaseUrl = process.env.DATABASE_URL;
        process.env.DATABASE_URL = "postgres://test@localhost/testdb";
        const client = {
          query: jest.fn(async () => ({ rows: [], rowCount: 0 })),
          release: jest.fn(),
        };
        const pool = {
          connect: jest.fn(async () => client),
          on: jest.fn(),
          end: jest.fn(),
        };

        try {
          jest.doMock("pg", () => ({
            Pool: class {
              constructor() {
                return pool;
              }
            },
          }));

          const mod = await import("../db-service");
          const sellerPubkey = "a".repeat(64);
          await mod.getOrderStatuses(["order-1"], sellerPubkey);

          expect(client.query).toHaveBeenCalledWith(
            expect.stringContaining("seller_pubkey = $2"),
            [["order-1"], sellerPubkey]
          );
          await mod.closeDbPool();
        } finally {
          process.env.DATABASE_URL = previousDatabaseUrl;
        }
      });
    });

    test("getOrderStatuses propagates read failures and releases its client", async () => {
      await jest.isolateModulesAsync(async () => {
        const previousDatabaseUrl = process.env.DATABASE_URL;
        process.env.DATABASE_URL = "postgres://test@localhost/testdb";
        const readFailure = new Error("database offline");
        const client = {
          query: jest.fn(async () => {
            throw readFailure;
          }),
          release: jest.fn(),
        };
        const pool = {
          connect: jest.fn(async () => client),
          on: jest.fn(),
          end: jest.fn(),
        };
        const consoleError = jest
          .spyOn(console, "error")
          .mockImplementation(() => undefined);

        try {
          jest.doMock("pg", () => ({
            Pool: class {
              constructor() {
                return pool;
              }
            },
          }));

          const mod = await import("../db-service");

          await expect(
            mod.getOrderStatuses(["order-1"], "a".repeat(64))
          ).rejects.toBe(readFailure);
          expect(client.release).toHaveBeenCalled();
          await mod.closeDbPool();
        } finally {
          consoleError.mockRestore();
          process.env.DATABASE_URL = previousDatabaseUrl;
        }
      });
    });

    test("markMessagesAsRead propagates write failures and releases its client", async () => {
      await jest.isolateModulesAsync(async () => {
        const previousDatabaseUrl = process.env.DATABASE_URL;
        process.env.DATABASE_URL = "postgres://test@localhost/testdb";
        const writeFailure = new Error("database offline");
        const client = {
          query: jest.fn(async (query: string) => {
            if (/UPDATE message_events\s+SET is_read/i.test(query)) {
              throw writeFailure;
            }
            return { rows: [], rowCount: 0 };
          }),
          release: jest.fn(),
        };
        const pool = {
          connect: jest.fn(async () => client),
          on: jest.fn(),
          end: jest.fn(),
        };
        const consoleError = jest
          .spyOn(console, "error")
          .mockImplementation(() => undefined);

        try {
          jest.doMock("pg", () => ({
            Pool: class {
              constructor() {
                return pool;
              }
            },
          }));

          const mod = await import("../db-service");

          await expect(
            mod.markMessagesAsRead(["1".repeat(64)], "a".repeat(64))
          ).rejects.toBe(writeFailure);
          expect(client.release).toHaveBeenCalledTimes(1);
          await mod.closeDbPool();
        } finally {
          consoleError.mockRestore();
          process.env.DATABASE_URL = previousDatabaseUrl;
        }
      });
    });

    // Money-path accessors must REJECT on a DB outage so webhook/payment
    // callers fail closed (500 + retry) instead of misreading an outage as
    // "no row" (null/[]/{valid:false}). The empty value is only for
    // genuinely missing rows. Pins the behavior flipped in task #268.
    describe("money-path read accessors propagate DB outages", () => {
      const readFailure = new Error("database offline");
      const pk = "a".repeat(64);

      async function withMockedPool(
        queryImpl: () => Promise<{ rows: unknown[]; rowCount: number }>,
        run: (mod: any, client: { release: jest.Mock }) => Promise<void>
      ) {
        await jest.isolateModulesAsync(async () => {
          const previousDatabaseUrl = process.env.DATABASE_URL;
          process.env.DATABASE_URL = "postgres://test@localhost/testdb";
          const client = {
            query: jest.fn(queryImpl),
            release: jest.fn(),
          };
          const pool = {
            connect: jest.fn(async () => client),
            on: jest.fn(),
            end: jest.fn(),
          };
          const consoleError = jest
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
          try {
            jest.doMock("pg", () => ({
              Pool: class {
                constructor() {
                  return pool;
                }
              },
            }));
            const mod = await import("../db-service");
            await run(mod, client);
            await mod.closeDbPool();
          } finally {
            consoleError.mockRestore();
            process.env.DATABASE_URL = previousDatabaseUrl;
          }
        });
      }

      const outageCases: Array<[string, (mod: any) => Promise<unknown>]> = [
        ["getStripeConnectAccount", (mod) => mod.getStripeConnectAccount(pk)],
        [
          "getSellerNotificationEmail",
          (mod) => mod.getSellerNotificationEmail(pk),
        ],
        [
          "getBuyerNotificationEmail",
          (mod) => mod.getBuyerNotificationEmail("order-1"),
        ],
        ["getUserAuthEmail", (mod) => mod.getUserAuthEmail(pk)],
        ["validateDiscountCode", (mod) => mod.validateDiscountCode("CODE", pk)],
        ["getDiscountCodesByPubkey", (mod) => mod.getDiscountCodesByPubkey(pk)],
        // Subscription reads feed cancel/update routes that must 500 on an
        // outage (never misread it as "not found"). Pins task #267.
        ["getSubscriptionById", (mod) => mod.getSubscriptionById(1)],
        [
          "getSubscriptionsByBuyerPubkey",
          (mod) => mod.getSubscriptionsByBuyerPubkey(pk),
        ],
        [
          "getSubscriptionsByBuyerEmail",
          (mod) => mod.getSubscriptionsByBuyerEmail("buyer@example.com"),
        ],
        [
          "getSubscriptionsBySellerPubkey",
          (mod) => mod.getSubscriptionsBySellerPubkey(pk),
        ],
        [
          "getSubscriptionNotifications",
          (mod) => mod.getSubscriptionNotifications(1),
        ],
      ];

      test.each(outageCases)(
        "%s rejects (never swallows) when the DB query fails",
        async (_name, call) => {
          await withMockedPool(
            async () => {
              throw readFailure;
            },
            async (mod, client) => {
              await expect(call(mod)).rejects.toBe(readFailure);
              expect(client.release).toHaveBeenCalled();
            }
          );
        }
      );

      const emptyResultCases: Array<
        [string, (mod: any) => Promise<unknown>, unknown]
      > = [
        [
          "getStripeConnectAccount",
          (mod) => mod.getStripeConnectAccount(pk),
          null,
        ],
        [
          "getSellerNotificationEmail",
          (mod) => mod.getSellerNotificationEmail(pk),
          null,
        ],
        [
          "getBuyerNotificationEmail",
          (mod) => mod.getBuyerNotificationEmail("order-1"),
          null,
        ],
        ["getUserAuthEmail", (mod) => mod.getUserAuthEmail(pk), null],
        [
          "validateDiscountCode",
          (mod) => mod.validateDiscountCode("CODE", pk),
          { valid: false },
        ],
        [
          "getDiscountCodesByPubkey",
          (mod) => mod.getDiscountCodesByPubkey(pk),
          [],
        ],
        ["getSubscriptionById", (mod) => mod.getSubscriptionById(1), null],
        [
          "getSubscriptionsByBuyerPubkey",
          (mod) => mod.getSubscriptionsByBuyerPubkey(pk),
          [],
        ],
        [
          "getSubscriptionsByBuyerEmail",
          (mod) => mod.getSubscriptionsByBuyerEmail("buyer@example.com"),
          [],
        ],
        [
          "getSubscriptionsBySellerPubkey",
          (mod) => mod.getSubscriptionsBySellerPubkey(pk),
          [],
        ],
        [
          "getSubscriptionNotifications",
          (mod) => mod.getSubscriptionNotifications(1),
          [],
        ],
      ];

      test.each(emptyResultCases)(
        "%s still returns the empty value for genuinely missing rows",
        async (_name, call, expected) => {
          await withMockedPool(
            async () => ({ rows: [], rowCount: 0 }),
            async (mod) => {
              await expect(call(mod)).resolves.toEqual(expected);
            }
          );
        }
      );
    });

    // A fresh self-host instance has an EMPTY local shop_slugs table (the slug
    // was claimed in the platform's database), so the slug→pubkey lookup must
    // fall back to the MM_SELF_HOST_* tenant config on a DB miss — otherwise
    // the storefront root 404s until something syncs the row. Platform
    // (multi-tenant) mode must be untouched: no fallback, DB row always wins.
    describe("fetchShopPubkeyBySlug self-host tenant fallback", () => {
      const TENANT_PK = "b".repeat(64);
      const OTHER_PK = "c".repeat(64);

      async function withSlugLookup(
        env: Record<string, string | undefined>,
        rows: Array<{ pubkey: string }>,
        run: (mod: any) => Promise<void>
      ) {
        await jest.isolateModulesAsync(async () => {
          const prev: Record<string, string | undefined> = {};
          const keys = [
            "DATABASE_URL",
            "MM_SELF_HOST",
            "MM_SELF_HOST_PUBKEY",
            "MM_SELF_HOST_SLUG",
          ];
          for (const k of keys) {
            prev[k] = process.env[k];
            const v = k in env ? env[k] : undefined;
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
          }
          const client = {
            query: jest.fn(async () => ({ rows, rowCount: rows.length })),
            release: jest.fn(),
          };
          const pool = {
            connect: jest.fn(async () => client),
            on: jest.fn(),
            end: jest.fn(),
          };
          try {
            jest.doMock("pg", () => ({
              Pool: class {
                constructor() {
                  return pool;
                }
              },
            }));
            const mod = await import("../db-service");
            await run(mod);
            await mod.closeDbPool();
          } finally {
            for (const k of keys) {
              if (prev[k] === undefined) delete process.env[k];
              else process.env[k] = prev[k];
            }
          }
        });
      }

      test("resolves the tenant slug from config when the DB misses", async () => {
        await withSlugLookup(
          {
            DATABASE_URL: "postgres://test@localhost/testdb",
            MM_SELF_HOST: "1",
            MM_SELF_HOST_PUBKEY: TENANT_PK,
            MM_SELF_HOST_SLUG: "green-pastures",
          },
          [],
          async (mod) => {
            await expect(
              mod.fetchShopPubkeyBySlug("green-pastures")
            ).resolves.toBe(TENANT_PK);
          }
        );
      });

      test("does NOT resolve a non-tenant slug on a self-host instance", async () => {
        await withSlugLookup(
          {
            DATABASE_URL: "postgres://test@localhost/testdb",
            MM_SELF_HOST: "1",
            MM_SELF_HOST_PUBKEY: TENANT_PK,
            MM_SELF_HOST_SLUG: "green-pastures",
          },
          [],
          async (mod) => {
            await expect(
              mod.fetchShopPubkeyBySlug("someone-else")
            ).resolves.toBeNull();
          }
        );
      });

      test("returns null on a DB miss when self-host is off (platform mode unchanged)", async () => {
        await withSlugLookup(
          { DATABASE_URL: "postgres://test@localhost/testdb" },
          [],
          async (mod) => {
            await expect(
              mod.fetchShopPubkeyBySlug("green-pastures")
            ).resolves.toBeNull();
          }
        );
      });

      test("an existing DB row always wins over the config fallback", async () => {
        await withSlugLookup(
          {
            DATABASE_URL: "postgres://test@localhost/testdb",
            MM_SELF_HOST: "1",
            MM_SELF_HOST_PUBKEY: TENANT_PK,
            MM_SELF_HOST_SLUG: "green-pastures",
          },
          [{ pubkey: OTHER_PK }],
          async (mod) => {
            await expect(
              mod.fetchShopPubkeyBySlug("green-pastures")
            ).resolves.toBe(OTHER_PK);
          }
        );
      });
    });
  });

  describe("db-service with Testcontainers (discounts, stats, cached events)", () => {
    maybeItTc("discount code CRUD using Postgres", async () => {
      await withPostgresDbService(async (db) => {
        await waitForTables(db, [
          "discount_codes",
          "pro_memberships",
          "pro_manual_invoices",
        ]);

        const expiration = Math.floor(Date.now() / 1000) + 3600;
        await db.addDiscountCode("CODE1", "pk1", 25, expiration);

        const inserted = await db.getDiscountCodesByPubkey("pk1");
        expect(inserted).toHaveLength(1);
        const insertedCode = inserted[0]!;
        expect(insertedCode.code).toBe("CODE1");
        expect(insertedCode.discount_percentage).toBeCloseTo(25);
        expect(insertedCode.expiration).toBe(expiration);

        await expect(db.validateDiscountCode("CODE1", "pk1")).resolves.toEqual({
          valid: false,
        });

        const { grantLifetimeMembership } = await import("../pro-membership");
        await grantLifetimeMembership({
          pubkey: "pk1",
          billingMethod: "manual",
        });

        const valid = await db.validateDiscountCode("CODE1", "pk1");
        expect(valid.valid).toBe(true);
        expect(valid.discount_percentage).toBeCloseTo(25);

        await db.addDiscountCode("CODE1", "pk1", 30, expiration);
        const updated = await db.validateDiscountCode("CODE1", "pk1");
        expect(updated.valid).toBe(true);
        expect(updated.discount_percentage).toBeCloseTo(30);

        await db.deleteDiscountCode("CODE1", "pk1");
        await expect(db.getDiscountCodesByPubkey("pk1")).resolves.toHaveLength(
          0
        );
        await expect(db.validateDiscountCode("CODE1", "pk1")).resolves.toEqual({
          valid: false,
        });
      });
    });

    maybeItTc(
      "fetchCachedEvents supports pubkey/limit/offset/since/until filters",
      async () => {
        await withPostgresDbService(async (db) => {
          await waitForTables(db, ["product_events"]);

          await db.cacheEvent(
            productEvent({
              id: "e1",
              pubkey: "alice",
              created_at: 10,
              content: "c1",
              sig: "s1",
            })
          );
          await db.cacheEvent(
            productEvent({
              id: "e2",
              pubkey: "bob",
              created_at: 20,
              content: "c2",
              sig: "s2",
            })
          );
          await db.cacheEvent(
            productEvent({
              id: "e3",
              pubkey: "alice",
              created_at: 30,
              content: "c3",
              sig: "s3",
            })
          );

          const all = await db.fetchCachedEvents(30402);
          expect(all.map((event) => event.id)).toEqual(["e3", "e2", "e1"]);

          const alice = await db.fetchCachedEvents(30402, { pubkey: "alice" });
          expect(alice.map((event) => event.id)).toEqual(["e3", "e1"]);

          const between = await db.fetchCachedEvents(30402, {
            since: 15,
            until: 30,
          });
          expect(between.map((event) => event.id)).toEqual(["e3", "e2"]);

          const limited = await db.fetchCachedEvents(30402, {
            limit: 1,
            offset: 1,
          });
          expect(limited.map((event) => event.id)).toEqual(["e2"]);
        });
      }
    );

    maybeItTc(
      "fetchProductsByPubkeyFromDb returns only the latest version per (pubkey, d-tag)",
      async () => {
        await withPostgresDbService(async (db) => {
          await waitForTables(db, ["product_events"]);

          // Three cached versions of the SAME listing (same pubkey + d-tag) —
          // product_events keeps every version, so without dedup all three leak.
          await db.cacheEvent(
            productEvent({
              id: "milk-old",
              pubkey: "alice",
              created_at: 10,
              tags: [["d", "milk"]],
              content: "old",
            })
          );
          await db.cacheEvent(
            productEvent({
              id: "milk-mid",
              pubkey: "alice",
              created_at: 20,
              tags: [["d", "milk"]],
              content: "mid",
            })
          );
          await db.cacheEvent(
            productEvent({
              id: "milk-new",
              pubkey: "alice",
              created_at: 30,
              tags: [["d", "milk"]],
              content: "new",
            })
          );
          // A second, distinct listing for the same seller (different d-tag).
          await db.cacheEvent(
            productEvent({
              id: "cheese",
              pubkey: "alice",
              created_at: 15,
              tags: [["d", "cheese"]],
              content: "cheese",
            })
          );
          // Another seller's listing must never leak in.
          await db.cacheEvent(
            productEvent({
              id: "bob-milk",
              pubkey: "bob",
              created_at: 40,
              tags: [["d", "milk"]],
              content: "bob",
            })
          );

          // Only the latest version of each of alice's two distinct listings,
          // newest first.
          const products = await db.fetchProductsByPubkeyFromDb("alice");
          expect(products.map((event) => event.id)).toEqual([
            "milk-new",
            "cheese",
          ]);
          expect(
            products.find((event) => event.id === "milk-new")?.content
          ).toBe("new");

          // Pagination is applied AFTER dedup, not over the raw stale rows.
          const limited = await db.fetchProductsByPubkeyFromDb("alice", 1, 1);
          expect(limited.map((event) => event.id)).toEqual(["cheese"]);
        });
      }
    );

    maybeItTc(
      "fetchProductsByPubkeyFromDb breaks created_at ties deterministically by id",
      async () => {
        await withPostgresDbService(async (db) => {
          await waitForTables(db, ["product_events"]);

          // Two same-second versions of one listing — DISTINCT ON must pick a
          // stable winner (higher id) rather than an arbitrary row.
          await db.cacheEvent(
            productEvent({
              id: "tie-a",
              pubkey: "carol",
              created_at: 50,
              tags: [["d", "jam"]],
              content: "a",
            })
          );
          await db.cacheEvent(
            productEvent({
              id: "tie-b",
              pubkey: "carol",
              created_at: 50,
              tags: [["d", "jam"]],
              content: "b",
            })
          );

          const products = await db.fetchProductsByPubkeyFromDb("carol");
          expect(products).toHaveLength(1);
          expect(products[0]!.id).toBe("tie-b");
        });
      }
    );

    maybeItTc(
      "cacheEvent keeps only the latest-only event per pubkey",
      async () => {
        await withPostgresDbService(async (db) => {
          await waitForTables(db, ["wallet_events"]);

          const first = {
            id: "wallet-1",
            pubkey: "wallet-owner",
            created_at: 100,
            kind: 17375,
            tags: [],
            content: "first",
            sig: "sig-1",
          } as NostrEvent;

          const second = {
            ...first,
            id: "wallet-2",
            created_at: 200,
            content: "second",
            sig: "sig-2",
          } as NostrEvent;

          await db.cacheEvent(first);
          await db.cacheEvent(second);

          const walletEvents =
            await db.fetchAllWalletEventsFromDb("wallet-owner");
          expect(walletEvents).toHaveLength(1);
          expect(walletEvents[0]?.id).toBe("wallet-2");
          expect(walletEvents[0]?.content).toBe("second");
        });
      }
    );

    maybeItTc(
      "cacheEvent keeps only the latest review per pubkey and d tag",
      async () => {
        await withPostgresDbService(async (db) => {
          await waitForTables(db, ["review_events"]);

          const first = {
            id: "review-1",
            pubkey: "reviewer-1",
            created_at: 100,
            kind: 31555,
            tags: [["d", "listing-1"]],
            content: "first review",
            sig: "sig-1",
          } as NostrEvent;

          const second = {
            ...first,
            id: "review-2",
            created_at: 200,
            content: "second review",
            sig: "sig-2",
          } as NostrEvent;

          await db.cacheEvent(first);
          await db.cacheEvent(second);

          const reviews = await db.fetchAllReviewsFromDb();
          expect(reviews).toHaveLength(1);
          expect(reviews[0]?.id).toBe("review-2");
          expect(reviews[0]?.content).toBe("second review");
        });
      }
    );

    maybeItTc(
      "cacheEventsTransaction keeps latest-only and review rows deduped within one batch",
      async () => {
        await withPostgresDbService(async (db) => {
          await waitForTables(db, ["wallet_events", "review_events"]);

          await db.cacheEvents([
            latestOnlyEvent({
              id: "wallet-old",
              pubkey: "wallet-owner",
              created_at: 100,
              content: "old wallet",
              sig: "wallet-sig-1",
            }),
            latestOnlyEvent({
              id: "wallet-new",
              pubkey: "wallet-owner",
              created_at: 200,
              content: "new wallet",
              sig: "wallet-sig-2",
            }),
            latestOnlyEvent({
              id: "wallet-other",
              pubkey: "wallet-other-owner",
              created_at: 150,
              content: "other wallet",
              sig: "wallet-sig-3",
            }),
            reviewEvent({
              id: "review-old",
              pubkey: "reviewer-1",
              created_at: 100,
              tags: [["d", "listing-a"]],
              content: "old review",
              sig: "review-sig-1",
            }),
            reviewEvent({
              id: "review-new",
              pubkey: "reviewer-1",
              created_at: 200,
              tags: [["d", "listing-a"]],
              content: "new review",
              sig: "review-sig-2",
            }),
            reviewEvent({
              id: "review-other",
              pubkey: "reviewer-1",
              created_at: 150,
              tags: [["d", "listing-b"]],
              content: "other review",
              sig: "review-sig-3",
            }),
          ]);

          const walletEvents =
            await db.fetchAllWalletEventsFromDb("wallet-owner");
          expect(walletEvents).toHaveLength(1);
          expect(walletEvents[0]?.id).toBe("wallet-new");

          const otherWalletEvents =
            await db.fetchAllWalletEventsFromDb("wallet-other-owner");
          expect(otherWalletEvents).toHaveLength(1);
          expect(otherWalletEvents[0]?.id).toBe("wallet-other");

          const reviews = await db.fetchAllReviewsFromDb();
          expect(reviews.map((event) => event.id)).toEqual([
            "review-new",
            "review-other",
          ]);
        });
      }
    );

    maybeItTc(
      "deleteCachedEventsByIds removes a product event and older same-d-tag versions only",
      async () => {
        await withPostgresDbService(async (db) => {
          await waitForTables(db, ["product_events"]);

          await db.cacheEvents([
            productEvent({
              id: "product-a1",
              pubkey: "seller-1",
              created_at: 100,
              tags: [["d", "listing-a"]],
              content: "old listing a",
              sig: "sig-a1",
            }),
            productEvent({
              id: "product-a2",
              pubkey: "seller-1",
              created_at: 200,
              tags: [["d", "listing-a"]],
              content: "middle listing a",
              sig: "sig-a2",
            }),
            productEvent({
              id: "product-a3",
              pubkey: "seller-1",
              created_at: 300,
              tags: [["d", "listing-a"]],
              content: "new listing a",
              sig: "sig-a3",
            }),
            productEvent({
              id: "product-b1",
              pubkey: "seller-1",
              created_at: 150,
              tags: [["d", "listing-b"]],
              content: "listing b",
              sig: "sig-b1",
            }),
          ]);

          await db.deleteCachedEventsByIds(["product-a2"]);

          await expect(
            db.fetchProductByIdFromDb("product-a1")
          ).resolves.toBeNull();
          await expect(
            db.fetchProductByIdFromDb("product-a2")
          ).resolves.toBeNull();
          await expect(
            db.fetchProductByIdFromDb("product-a3")
          ).resolves.toMatchObject({
            id: "product-a3",
            content: "new listing a",
          });
          await expect(
            db.fetchProductByIdFromDb("product-b1")
          ).resolves.toMatchObject({
            id: "product-b1",
            content: "listing b",
          });
        });
      }
    );

    maybeItTc(
      "seller order state rejects forged authority and enforces atomic lifecycle transitions",
      async () => {
        await withPostgresDbService(async (db) => {
          await waitForTables(db, ["message_events", "seller_order_states"]);

          const sellerPubkey = "a".repeat(64);
          const buyerPubkey = "b".repeat(64);
          const ephemeralPubkey = "e".repeat(64);
          const sourceMessageId = "1".repeat(64);
          const secondSourceMessageId = "2".repeat(64);
          const thirdSourceMessageId = "3".repeat(64);
          const pool = db.getDbPool();
          const client = await pool.connect();
          try {
            await client.query(
              `INSERT INTO message_events
                 (id, pubkey, created_at, kind, tags, content, sig)
               VALUES
                 ($1, $2, 1, 1059, $3::jsonb, 'encrypted', $4),
                 ($5, $2, 2, 1059, $3::jsonb, 'encrypted', $4),
                 ($6, $2, 3, 1059, $3::jsonb, 'encrypted', $4)`,
              [
                sourceMessageId,
                ephemeralPubkey,
                JSON.stringify([["p", sellerPubkey]]),
                "f".repeat(128),
                secondSourceMessageId,
                thirdSourceMessageId,
              ]
            );
          } finally {
            client.release();
          }

          const cachedMessages = await db.fetchAllMessagesFromDb(sellerPubkey);
          expect(cachedMessages).toHaveLength(3);
          expect(
            cachedMessages.every(
              (message) => typeof message.created_at === "number"
            )
          ).toBe(true);

          const base = {
            sellerPubkey,
            buyerPubkey,
            orderId: "order-secure",
            expectedStatus: "pending" as const,
            status: "confirmed" as const,
            messageId: sourceMessageId,
          };

          await expect(
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: ephemeralPubkey,
              transitionId: "forged-outer-author",
            })
          ).resolves.toEqual({ outcome: "forbidden" });

          await expect(
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: buyerPubkey,
              transitionId: "buyer-seller-transition",
            })
          ).resolves.toEqual({ outcome: "forbidden" });

          await expect(
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: sellerPubkey,
              status: "shipped",
              transitionId: "skipped-confirmation",
            })
          ).resolves.toEqual({
            outcome: "conflict",
            currentStatus: "pending",
          });

          await expect(
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: sellerPubkey,
              transitionId: "confirm-once",
            })
          ).resolves.toEqual({
            outcome: "updated",
            status: "confirmed",
            version: 1,
          });

          await expect(
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: sellerPubkey,
              transitionId: "confirm-once",
            })
          ).resolves.toEqual({
            outcome: "idempotent",
            status: "confirmed",
            version: 1,
          });

          await expect(
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: buyerPubkey,
              expectedStatus: "confirmed",
              status: "shipped",
              transitionId: "buyer-cannot-ship",
            })
          ).resolves.toEqual({ outcome: "forbidden" });

          const concurrent = await Promise.all([
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: sellerPubkey,
              expectedStatus: "confirmed",
              status: "shipped",
              transitionId: "ship-a",
            }),
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: sellerPubkey,
              expectedStatus: "confirmed",
              status: "shipped",
              transitionId: "ship-b",
            }),
          ]);
          expect(concurrent).toEqual(
            expect.arrayContaining([
              { outcome: "updated", status: "shipped", version: 2 },
              { outcome: "conflict", currentStatus: "shipped" },
            ])
          );

          await expect(
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: sellerPubkey,
              expectedStatus: "shipped",
              status: "completed",
              transitionId: "complete-once",
            })
          ).resolves.toEqual({
            outcome: "updated",
            status: "completed",
            version: 3,
          });

          await expect(
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: sellerPubkey,
              transitionId: "confirm-once",
            })
          ).resolves.toEqual({
            outcome: "idempotent",
            status: "confirmed",
            version: 1,
          });
          await expect(
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: ephemeralPubkey,
              transitionId: "confirm-once",
            })
          ).resolves.toEqual({ outcome: "forbidden" });

          await expect(
            db.transitionSellerOrderStatus({
              ...base,
              actorPubkey: sellerPubkey,
              orderId: "different-order",
              transitionId: "reuse-source",
            })
          ).resolves.toEqual({ outcome: "not_found" });

          await expect(
            db.getOrderStatuses(["order-secure"], sellerPubkey)
          ).resolves.toEqual({ "order-secure": "completed" });
          await expect(
            db.getOrderStatuses(["order-secure"], ephemeralPubkey)
          ).resolves.toEqual({});

          // A self-declared buyer must NOT be able to init a "canceled"
          // state from a publicly observable wrap id — that would squat the
          // UNIQUE (seller_pubkey, source_message_id) slot and block the
          // real order forever. Uses a fresh wrap so the negative case can't
          // be masked by an existing binding, and the seller must still be
          // able to claim the wrap afterwards.
          await expect(
            db.transitionSellerOrderStatus({
              actorPubkey: buyerPubkey,
              sellerPubkey,
              buyerPubkey,
              orderId: "order-early-cancel",
              expectedStatus: "pending",
              status: "canceled",
              messageId: thirdSourceMessageId,
              transitionId: "squat-attempt",
            })
          ).resolves.toEqual({ outcome: "forbidden" });
          await expect(
            db.getOrderStatuses(["order-early-cancel"], sellerPubkey)
          ).resolves.toEqual({});
          await expect(
            db.transitionSellerOrderStatus({
              actorPubkey: sellerPubkey,
              sellerPubkey,
              buyerPubkey,
              orderId: "order-early-cancel",
              expectedStatus: "pending",
              status: "confirmed",
              messageId: thirdSourceMessageId,
              transitionId: "seller-init-after-squat-attempt",
            })
          ).resolves.toEqual({
            outcome: "updated",
            status: "confirmed",
            version: 1,
          });

          await expect(
            db.transitionSellerOrderStatus({
              actorPubkey: sellerPubkey,
              sellerPubkey,
              buyerPubkey,
              orderId: "order-cancel",
              expectedStatus: "pending",
              status: "confirmed",
              messageId: secondSourceMessageId,
              transitionId: "confirm-before-cancel",
            })
          ).resolves.toMatchObject({ outcome: "updated" });
          await expect(
            db.transitionSellerOrderStatus({
              actorPubkey: buyerPubkey,
              sellerPubkey,
              buyerPubkey: null,
              orderId: "order-cancel",
              expectedStatus: "confirmed",
              status: "canceled",
              transitionId: "buyer-cancel",
            })
          ).resolves.toEqual({
            outcome: "updated",
            status: "canceled",
            version: 2,
          });
          await expect(
            db.transitionSellerOrderStatus({
              actorPubkey: sellerPubkey,
              sellerPubkey,
              buyerPubkey,
              orderId: "order-cancel",
              expectedStatus: "canceled",
              status: "shipped",
              messageId: secondSourceMessageId,
              transitionId: "resurrect-canceled",
            })
          ).resolves.toEqual({
            outcome: "conflict",
            currentStatus: "canceled",
          });
        });
      }
    );
  });
});

describe("fetchProfilePubkeyByNameSlug (indexed lookup)", () => {
  const PUBKEY_A = "a".repeat(64);
  const PUBKEY_B = "b".repeat(64);

  async function withMockedPool(
    queryImpl: (text: string, values: any[]) => Promise<{ rows: any[] }>,
    callback: (db: DbServiceModule, query: jest.Mock) => Promise<void>
  ): Promise<void> {
    await jest.isolateModulesAsync(async () => {
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgres://test@localhost/testdb";
      try {
        const query = jest.fn(queryImpl);
        const client = { query, release: jest.fn() } as any;
        const pool = { connect: jest.fn(async () => client), on: jest.fn() };
        jest.doMock("pg", () => ({
          Pool: class {
            constructor() {
              return pool;
            }
          },
        }));
        const db = await import("../db-service");
        // getDbPool() is lazy: schema init (DDL batch + one-time backfill)
        // only starts on first use. Trigger it, wait for the single-flight
        // init promise to settle, then clear so the assertions below see only
        // the lookup's own queries.
        db.getDbPool();
        await db.ensureTablesInitialized().catch(() => {});
        query.mockClear();
        await callback(db, query);
      } finally {
        process.env.DATABASE_URL = prev;
      }
    });
  }

  test("resolves a unique exact slug via the name_slug column", async () => {
    await withMockedPool(
      async () => ({ rows: [{ pubkey: PUBKEY_A }] }),
      async (db, query) => {
        await expect(
          db.fetchProfilePubkeyByNameSlug("Shop-1-Best")
        ).resolves.toBe(PUBKEY_A);
        const [text, values] = query.mock.calls[0];
        expect(text).toContain("name_slug = $1");
        expect(text).not.toContain("content");
        expect(values).toEqual(["Shop-1-Best"]);
        // Unique hit: no disambiguation query needed.
        expect(query).toHaveBeenCalledTimes(1);
      }
    );
  });

  test("returns null when more than one profile shares the exact slug", async () => {
    await withMockedPool(
      async () => ({ rows: [{ pubkey: PUBKEY_A }, { pubkey: PUBKEY_B }] }),
      async (db) => {
        await expect(
          db.fetchProfilePubkeyByNameSlug("Duplicate-Name")
        ).resolves.toBeNull();
      }
    );
  });

  test("falls back to the <slug>-<pubkey prefix> form on no exact match", async () => {
    await withMockedPool(
      async (text) => {
        if (typeof text === "string" && text.includes("pubkey LIKE")) {
          return { rows: [{ pubkey: `abcd1234${"f".repeat(56)}` }] };
        }
        return { rows: [] };
      },
      async (db, query) => {
        await expect(
          db.fetchProfilePubkeyByNameSlug("Some-Shop-abcd1234")
        ).resolves.toBe(`abcd1234${"f".repeat(56)}`);
        expect(query).toHaveBeenCalledTimes(2);
        const likeCall = query.mock.calls.find(
          ([text]) => typeof text === "string" && text.includes("pubkey LIKE")
        );
        expect(likeCall?.[1]).toEqual(["Some-Shop", "abcd1234"]);
      }
    );
  });

  test("returns null for a slug with no match and no pubkey suffix", async () => {
    await withMockedPool(
      async () => ({ rows: [] }),
      async (db, query) => {
        await expect(
          db.fetchProfilePubkeyByNameSlug("No-Such-Shop")
        ).resolves.toBeNull();
        expect(query).toHaveBeenCalledTimes(1);
      }
    );
  });

  test("swallows a DB outage as null and releases the client", async () => {
    await jest.isolateModulesAsync(async () => {
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgres://test@localhost/testdb";
      try {
        const client = {
          query: jest.fn(async () => {
            throw new Error("connection reset");
          }),
          release: jest.fn(),
        } as any;
        const pool = { connect: jest.fn(async () => client), on: jest.fn() };
        jest.doMock("pg", () => ({
          Pool: class {
            constructor() {
              return pool;
            }
          },
        }));
        const db = await import("../db-service");
        await expect(
          db.fetchProfilePubkeyByNameSlug("Shop-1-Best")
        ).resolves.toBeNull();
        expect(client.release).toHaveBeenCalled();
      } finally {
        process.env.DATABASE_URL = prev;
      }
    });
  });
});

describe("profile name_slug backfill (one-time migration)", () => {
  function mockPoolWith(
    queryImpl: (text: unknown, values?: any[]) => Promise<{ rows: any[] }>
  ) {
    const query = jest.fn(queryImpl);
    const client = { query, release: jest.fn() } as any;
    const pool = { connect: jest.fn(async () => client), on: jest.fn() };
    jest.doMock("pg", () => ({
      Pool: class {
        constructor() {
          return pool;
        }
      },
    }));
    return { query };
  }

  test("first boot backfills in bounded batches AFTER the DDL commit and records a marker", async () => {
    await jest.isolateModulesAsync(async () => {
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgres://test@localhost/testdb";
      try {
        let candidateCalls = 0;
        const { query } = mockPoolWith(async (text) => {
          if (
            typeof text === "string" &&
            text.includes("SELECT id FROM profile_events")
          ) {
            candidateCalls += 1;
            return {
              rows:
                candidateCalls === 1 ? [{ id: "id-1" }, { id: "id-2" }] : [],
            };
          }
          return { rows: [] };
        });

        const db = await import("../db-service");
        db.getDbPool();
        await db.ensureTablesInitialized();

        const texts = query.mock.calls.map(([t]) =>
          typeof t === "string" ? t : ""
        );
        const commitIndex = texts.findIndex((t) => t.trim() === "COMMIT");
        const updateIndex = texts.findIndex((t) =>
          t.includes("UPDATE profile_events")
        );
        const markerIndex = texts.findIndex((t) =>
          t.includes("INSERT INTO pro_settings")
        );
        expect(commitIndex).toBeGreaterThanOrEqual(0);
        // The data scan must never run inside the advisory-locked DDL
        // transaction (which holds an exclusive profile_events lock).
        expect(updateIndex).toBeGreaterThan(commitIndex);
        expect(markerIndex).toBeGreaterThan(updateIndex);

        const updateCall = query.mock.calls[updateIndex]!;
        expect(updateCall[0]).toContain("profile_name_slug_from_content");
        expect(updateCall[0]).toContain("id = ANY($1::text[])");
        expect(updateCall[1]).toEqual([["id-1", "id-2"]]);

        const candidatesIndex = texts.findIndex((t) =>
          t.includes("SELECT id FROM profile_events")
        );
        const candidatesCall = query.mock.calls[candidatesIndex]!;
        expect(candidatesCall[0]).toContain("LIMIT $2");
        expect(candidatesCall[1]).toEqual(["", 500]);
      } finally {
        process.env.DATABASE_URL = prev;
      }
    });
  });

  test("skips the backfill entirely when the completion marker exists", async () => {
    await jest.isolateModulesAsync(async () => {
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgres://test@localhost/testdb";
      try {
        const { query } = mockPoolWith(async (text) => {
          if (
            typeof text === "string" &&
            text.includes("SELECT value FROM pro_settings")
          ) {
            return { rows: [{ value: "2026-11-11T00:00:00.000Z" }] };
          }
          return { rows: [] };
        });

        const db = await import("../db-service");
        db.getDbPool();
        await db.ensureTablesInitialized();

        const texts = query.mock.calls.map(([t]) =>
          typeof t === "string" ? t : ""
        );
        expect(
          texts.some((t) => t.includes("SELECT id FROM profile_events"))
        ).toBe(false);
        expect(texts.some((t) => t.includes("UPDATE profile_events"))).toBe(
          false
        );
      } finally {
        process.env.DATABASE_URL = prev;
      }
    });
  });

  test("slug reads wait for schema init instead of racing the migration", async () => {
    await jest.isolateModulesAsync(async () => {
      const prev = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgres://test@localhost/testdb";
      try {
        let releaseCommit: (() => void) | null = null;
        const { query } = mockPoolWith(async (text) => {
          if (typeof text === "string" && text.trim() === "COMMIT") {
            await new Promise<void>((resolve) => {
              releaseCommit = resolve;
            });
          }
          return { rows: [] };
        });

        const db = await import("../db-service");
        db.getDbPool();
        const readPromise = db.fetchProfilePubkeyByNameSlug("Shop-1-Best");

        // Give the read every chance to (incorrectly) race ahead of init.
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(
          query.mock.calls.some(
            ([t]) => typeof t === "string" && t.includes("name_slug = $1")
          )
        ).toBe(false);

        releaseCommit!();
        await expect(readPromise).resolves.toBeNull();
        expect(
          query.mock.calls.some(
            ([t]) => typeof t === "string" && t.includes("name_slug = $1")
          )
        ).toBe(true);
      } finally {
        process.env.DATABASE_URL = prev;
      }
    });
  });
});
