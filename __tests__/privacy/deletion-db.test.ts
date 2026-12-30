/** @jest-environment node */
import { randomUUID } from "node:crypto";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type Event,
} from "nostr-tools";
import { processDeletionOperation } from "@/utils/privacy/deletion";
import {
  cacheEvent,
  cacheEvents,
  ensureTablesInitialized,
  getDbPool,
} from "@/utils/db/db-service";
import { initializeProductEventStock } from "@/utils/db/inventory-service";
import { PRIVACY_EVENT_TABLES } from "@/utils/privacy/schema";

// These tests isolate database behavior; public-content moderation has its own suite.
jest.mock("@/utils/server/content-moderation", () => ({
  setModerationDecisionStore: jest.fn(),
  assertPublicEventAllowed: jest.fn(async () => {}),
  filterAllowedPublicEvents: jest.fn(async (events: Event[]) => events),
}));

// Run only against an explicitly supplied isolated PostgreSQL database.
const describeDb = process.env.PRIVACY_TEST_DATABASE_URL
  ? describe
  : describe.skip;
const key = generateSecretKey();
const owner = getPublicKey(key);
const otherKey = generateSecretKey();
const other = getPublicKey(otherKey);
let db: ReturnType<typeof getDbPool>;
const makeEvent = (
  pubkey = owner,
  created_at = Math.floor(Date.now() / 1000) - 10,
  kind = 30402,
  tags: string[][] = []
) =>
  finalizeEvent(
    { kind, created_at, tags, content: "synthetic privacy test" },
    pubkey === owner ? key : otherKey
  );
async function seed(event: Event, table = "product_events") {
  await db.query(
    `INSERT INTO ${table}(id,pubkey,kind,created_at,tags,content,sig)
    VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
    [
      event.id,
      event.pubkey,
      event.kind,
      event.created_at,
      JSON.stringify(event.tags),
      event.content,
      event.sig,
    ]
  );
}
async function prepare(
  mode = "data",
  categories = ["content"],
  requestId: string = randomUUID()
) {
  return processDeletionOperation(db, owner, {
    operation: "prepare",
    requestId,
    mode,
    categories,
    relays: ["wss://relay.example"],
  });
}
async function execute(receipt: any, overrides = {}) {
  const signedEvents = receipt.templates.map((t: any) =>
    finalizeEvent(JSON.parse(JSON.stringify(t)), key)
  );
  return processDeletionOperation(db, owner, {
    operation: "execute",
    requestId: receipt.id,
    confirmed: true,
    signedEvents,
    ...overrides,
  });
}

describeDb("account/data deletion against PostgreSQL", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.PRIVACY_TEST_DATABASE_URL!;
    await ensureTablesInitialized();
    db = getDbPool();
    // Explicit historical fixture: the corrected bootstrap now uses email/token.
    // These cases exercise deletion compatibility with pubkey/token_hash tables.
    await db.query(`DROP TABLE account_recovery_tokens;
      CREATE TABLE account_recovery_tokens (
        id SERIAL PRIMARY KEY, pubkey VARCHAR(64) NOT NULL,
        token_hash VARCHAR(255) NOT NULL, expires_at TIMESTAMP NOT NULL,
        used BOOLEAN DEFAULT FALSE, created_at TIMESTAMP DEFAULT now()
      )`);
  }, 60000);
  beforeEach(async () => {
    await db.query(
      "DELETE FROM inventory_log WHERE product_id IN (SELECT product_id FROM inventory WHERE seller_pubkey=ANY($1::text[]))",
      [[owner, other]]
    );
    await db.query(
      "DELETE FROM inventory WHERE seller_pubkey=ANY($1::text[])",
      [[owner, other]]
    );
    for (const table of PRIVACY_EVENT_TABLES)
      await db.query(
        `DELETE FROM ${table} WHERE pubkey=ANY($1::text[]) OR tags @> $2::jsonb`,
        [[owner, other], JSON.stringify([["p", owner]])]
      );
    for (const table of [
      "privacy_deletion_requests",
      "privacy_event_suppressions",
      "privacy_deleted_events",
    ])
      await db.query(
        `DELETE FROM ${table} WHERE owner_pubkey=ANY($1::text[])`,
        [[owner, other]]
      );
    for (const table of [
      "account_recovery_tokens",
      "account_recovery",
      "email_auth",
      "pro_memberships",
    ])
      await db.query(`DELETE FROM ${table} WHERE pubkey=ANY($1::text[])`, [
        [owner, other],
      ]);
    await db.query(
      "DELETE FROM mcp_orders WHERE buyer_pubkey=ANY($1::text[]) OR seller_pubkey=ANY($1::text[])",
      [[owner, other]]
    );
  });
  afterAll(async () => {
    await db?.end();
  });

  it("deletes only selected owner content, keeps auth and prevents recaching old events", async () => {
    const own = makeEvent();
    const theirs = makeEvent(other);
    const config = makeEvent(owner, own.created_at, 10002, [
      ["r", "wss://known.example"],
    ]);
    await seed(own);
    await seed(theirs);
    await seed(config, "config_events");
    await db.query(
      "INSERT INTO email_auth(email,password_hash,pubkey,encrypted_nsec) VALUES($1,'test',$2,'test')",
      [`${owner}@example.invalid`, owner]
    );
    const receipt = await prepare();
    expect(receipt.eventCount).toBe(1);
    expect(receipt.relays).toContain("wss://known.example/");
    await execute(receipt);
    expect(
      (await db.query("SELECT id FROM product_events WHERE pubkey=$1", [owner]))
        .rowCount
    ).toBe(0);
    expect(
      (await db.query("SELECT id FROM product_events WHERE pubkey=$1", [other]))
        .rowCount
    ).toBe(1);
    expect(
      (await db.query("SELECT id FROM config_events WHERE pubkey=$1", [owner]))
        .rowCount
    ).toBe(1);
    expect(
      (await db.query("SELECT id FROM email_auth WHERE pubkey=$1", [owner]))
        .rowCount
    ).toBe(1);
    await seed(own);
    expect(
      (await db.query("SELECT id FROM product_events WHERE id=$1", [own.id]))
        .rowCount
    ).toBe(0);
    const fresh = makeEvent(
      owner,
      Number(
        (
          await db.query(
            "SELECT cutoff FROM privacy_deletion_requests WHERE id=$1",
            [receipt.id]
          )
        ).rows[0].cutoff
      ) + 1
    );
    await seed(fresh);
    expect(
      (await db.query("SELECT id FROM product_events WHERE id=$1", [fresh.id]))
        .rowCount
    ).toBe(1);
  });
  it("removes future-dated cached gift wraps addressed to the owner, without pretending the owner can sign for their author", async () => {
    const wrap = makeEvent(other, Math.floor(Date.now() / 1000) + 3600, 1059, [
      ["p", owner],
    ]);
    await seed(wrap, "message_events");
    const receipt = await prepare("data", ["messages"]);
    expect(receipt.eventCount).toBe(1);
    expect(receipt.templates).toEqual([]);
    await execute(receipt);
    await seed(wrap, "message_events");
    expect(
      (await db.query("SELECT id FROM message_events WHERE id=$1", [wrap.id]))
        .rowCount
    ).toBe(0);
  });
  it("binds requests to owner and immutable scope and rejects substituted deletion signatures", async () => {
    await seed(makeEvent());
    const receipt = await prepare();
    await expect(
      processDeletionOperation(db, other, {
        operation: "status",
        requestId: receipt.id,
      })
    ).rejects.toThrow(/not found/);
    await expect(prepare("data", ["preferences"], receipt.id)).rejects.toThrow(
      /different scope/
    );
    const wrong = receipt.templates.map((t: any) =>
      finalizeEvent(JSON.parse(JSON.stringify(t)), otherKey)
    );
    await expect(execute(receipt, { signedEvents: wrong })).rejects.toThrow(
      /substituted/
    );
    expect(
      (await db.query("SELECT id FROM product_events WHERE pubkey=$1", [owner]))
        .rowCount
    ).toBe(1);
  });
  it("includes address references for replaceable content and preserves data on unconfirmed execution", async () => {
    const event = makeEvent(owner, Math.floor(Date.now() / 1000) - 10, 30402, [
      ["d", "test-address"],
    ]);
    await seed(event);
    const receipt = await prepare();
    expect(receipt.templates[0]!.tags).toContainEqual([
      "a",
      `30402:${owner}:test-address`,
    ]);
    await expect(execute(receipt, { confirmed: false })).rejects.toThrow(
      /confirmation/
    );
    expect(
      (await db.query("SELECT id FROM product_events WHERE id=$1", [event.id]))
        .rowCount
    ).toBe(1);
  });
  it("rolls back suppression and data removal on database failure, then safely retries", async () => {
    const event = makeEvent();
    await seed(event);
    const receipt = await prepare();
    await db.query(`CREATE OR REPLACE FUNCTION privacy_test_failure() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER privacy_test_fail BEFORE DELETE ON product_events FOR EACH ROW EXECUTE FUNCTION privacy_test_failure()`);
    try {
      await expect(execute(receipt)).rejects.toThrow(/synthetic failure/);
    } finally {
      await db.query(
        "DROP TRIGGER privacy_test_fail ON product_events; DROP FUNCTION privacy_test_failure()"
      );
    }
    expect(
      (
        await db.query(
          "SELECT * FROM privacy_event_suppressions WHERE owner_pubkey=$1",
          [owner]
        )
      ).rowCount
    ).toBe(0);
    expect(
      (await db.query("SELECT id FROM product_events WHERE id=$1", [event.id]))
        .rowCount
    ).toBe(1);
    await execute(receipt);
    await execute(receipt);
    expect(
      (await db.query("SELECT id FROM product_events WHERE id=$1", [event.id]))
        .rowCount
    ).toBe(0);
  });
  it("full account deletion removes credentials, revokes keys and preserves recovery funds and other accounts", async () => {
    await db.query(
      "INSERT INTO email_auth(email,password_hash,pubkey,encrypted_nsec) VALUES($1,'test',$2,'test'),($3,'test',$4,'test')",
      [`${owner}@example.invalid`, owner, `${other}@example.invalid`, other]
    );
    await db.query(
      "INSERT INTO mcp_api_keys(key_prefix,key_hash,name,pubkey,encrypted_nsec) VALUES($1,$2,'test',$3,'test')",
      [randomUUID(), randomUUID(), owner]
    );
    const wallet = makeEvent(owner, Math.floor(Date.now() / 1000) - 10, 7375);
    await seed(wallet, "wallet_events");
    const receipt = await prepare("account", []);
    await execute(receipt);
    expect(
      (await db.query("SELECT id FROM email_auth WHERE pubkey=$1", [owner]))
        .rowCount
    ).toBe(0);
    expect(
      (await db.query("SELECT id FROM email_auth WHERE pubkey=$1", [other]))
        .rowCount
    ).toBe(1);
    const api = (
      await db.query(
        "SELECT is_active,encrypted_nsec FROM mcp_api_keys WHERE pubkey=$1",
        [owner]
      )
    ).rows[0];
    expect(api).toEqual({ is_active: false, encrypted_nsec: null });
    expect(
      (await db.query("SELECT id FROM wallet_events WHERE id=$1", [wallet.id]))
        .rowCount
    ).toBe(1);
    expect(
      (
        await db.query("SELECT value FROM pro_settings WHERE key=$1", [
          `assistant_session_revoked_before:${owner}`,
        ])
      ).rowCount
    ).toBe(1);
  });
  it("completes empty-account deletion and safely retries with public-key recovery tokens", async () => {
    for (const pubkey of [owner, other])
      await db.query(
        `INSERT INTO account_recovery_tokens(pubkey,token_hash,expires_at)
        VALUES($1,$2,now()+interval '1 hour')`,
        [pubkey, randomUUID()]
      );
    const receipt = await prepare("account", []);
    expect(receipt.eventCount).toBe(0);
    expect(receipt.templates).toEqual([]);
    expect((await execute(receipt)).status).toBe("completed");
    expect((await execute(receipt)).status).toBe("completed");
    expect(
      (await db.query("SELECT pubkey FROM account_recovery_tokens")).rows
    ).toEqual([{ pubkey: other }]);
  });
  it.each([false, true])(
    "handles legacy email recovery tokens without deleting another identity's tokens (shared email: %s)",
    async (shared) => {
      const ownEmail = `${owner}@example.invalid`;
      const otherEmail = shared ? ownEmail : `${other}@example.invalid`;
      await db.query(
        "ALTER TABLE account_recovery_tokens RENAME TO privacy_test_modern_recovery_tokens"
      );
      try {
        await db.query(`CREATE TABLE account_recovery_tokens (
        id SERIAL PRIMARY KEY,email VARCHAR(255) NOT NULL,token VARCHAR(255) NOT NULL UNIQUE,
        expires_at TIMESTAMP NOT NULL,used BOOLEAN DEFAULT FALSE,created_at TIMESTAMP DEFAULT now(),
        token_hash VARCHAR(255))`);
        for (const [pubkey, email] of [
          [owner, ownEmail],
          [other, otherEmail],
        ]) {
          await db.query(
            `INSERT INTO account_recovery(pubkey,email,recovery_key_hash,recovery_encrypted_nsec,auth_type)
          VALUES($1,$2,'synthetic','synthetic','email')`,
            [pubkey, email]
          );
          await db.query(
            `INSERT INTO email_auth(email,password_hash,pubkey,encrypted_nsec)
          VALUES($1,'synthetic',$2,'synthetic')`,
            [`${pubkey}@example.invalid`, pubkey]
          );
          await db.query(
            `INSERT INTO account_recovery_tokens(email,token,expires_at)
          VALUES($1,$2,now()+interval '1 hour')`,
            [email, randomUUID()]
          );
        }
        const receipt = await prepare("account", []);
        expect(receipt.templates).toEqual([]);
        expect((await execute(receipt)).status).toBe("completed");
        expect((await execute(receipt)).status).toBe("completed");
        expect((await db.query("SELECT pubkey FROM email_auth")).rows).toEqual([
          { pubkey: other },
        ]);
        expect(
          (await db.query("SELECT pubkey FROM account_recovery")).rows
        ).toEqual([{ pubkey: other }]);
        const tokens = await db.query(
          "SELECT email FROM account_recovery_tokens"
        );
        expect(tokens.rows).toHaveLength(shared ? 2 : 1);
        expect(tokens.rows.every((row) => row.email === otherEmail)).toBe(true);
      } finally {
        await db.query("DROP TABLE account_recovery_tokens");
        await db.query(
          "ALTER TABLE privacy_test_modern_recovery_tokens RENAME TO account_recovery_tokens"
        );
      }
    }
  );
  it("blocks account deletion while charges recur and rechecks obligations at execution", async () => {
    const receipt = await prepare("account", []);
    await db.query(
      "INSERT INTO pro_memberships(pubkey,status,stripe_subscription_id) VALUES($1,'active','sub_test')",
      [owner]
    );
    await expect(execute(receipt)).rejects.toThrow(/membership/);
    const blocked = await prepare("account", []);
    expect(blocked.blockers.join(" ")).toMatch(/membership/);
  });
  it("records honest failed relay status and permits status/retry after local credential deletion", async () => {
    await seed(makeEvent());
    const receipt = await prepare("account", []);
    await execute(receipt);
    const results = receipt.relays.map((relay: string) => ({
      relay,
      accepted: 0,
      failed: receipt.templates.length,
    }));
    const partial = await processDeletionOperation(db, owner, {
      operation: "relay-status",
      requestId: receipt.id,
      results,
    });
    expect(partial.status).toBe("partial");
    const status = await processDeletionOperation(db, owner, {
      operation: "status",
      requestId: receipt.id,
    });
    expect(
      "signedEvents" in status ? status.signedEvents : undefined
    ).toHaveLength(receipt.templates.length);
    expect(
      (
        await processDeletionOperation(db, owner, {
          operation: "relay-status",
          requestId: receipt.id,
          results: receipt.relays.map((relay: string) => ({
            relay,
            accepted: receipt.templates.length,
            failed: 0,
          })),
        })
      ).status
    ).toBe("completed");
  });
  it("anonymizes only the requesting buyer's finished-order PII and retains settlement facts", async () => {
    for (const [buyer, seller] of [
      [owner, other],
      [other, owner],
    ]) {
      await db.query(
        `INSERT INTO mcp_orders(order_id,buyer_pubkey,seller_pubkey,product_id,amount_total,
        buyer_email,shipping_address,payment_status,order_status)
        VALUES($1,$2,$3,'test',12,$4,'{"street":"synthetic"}','paid','delivered')`,
        [randomUUID(), buyer, seller, `${buyer}@example.invalid`]
      );
    }
    await execute(await prepare("data", ["messages"]));
    const owned = (
      await db.query(
        "SELECT buyer_email,shipping_address,amount_total FROM mcp_orders WHERE buyer_pubkey=$1",
        [owner]
      )
    ).rows[0];
    expect(owned.buyer_email).toBeNull();
    expect(owned.shipping_address).toBeNull();
    expect(Number(owned.amount_total)).toBe(12);
    expect(
      (
        await db.query(
          "SELECT buyer_email FROM mcp_orders WHERE buyer_pubkey=$1",
          [other]
        )
      ).rows[0].buyer_email
    ).toBe(`${other}@example.invalid`);
  });
  it("serializes concurrent deletion/retry/cache ingestion while allowing explicitly new content", async () => {
    await seed(makeEvent());
    const receipt = await prepare();
    const cutoff = Number(
      (
        await db.query(
          "SELECT cutoff FROM privacy_deletion_requests WHERE id=$1",
          [receipt.id]
        )
      ).rows[0].cutoff
    );
    const stale = makeEvent(owner, cutoff - 1, 30402, [["d", "racing-old"]]);
    const fresh = makeEvent(owner, cutoff + 1, 30402, [
      ["d", "new-after-request"],
    ]);
    await Promise.all([
      execute(receipt),
      execute(receipt),
      seed(stale),
      seed(fresh),
    ]);
    expect(
      (
        await db.query("SELECT id FROM product_events WHERE pubkey=$1", [owner])
      ).rows.map((r: { id: string }) => r.id)
    ).toEqual([fresh.id]);
  });
  it("actual single/batch cache ingestion cannot erase fresh profile/config/community/review replacements with suppressed predecessors", async () => {
    const entries = [
      { kind: 0, table: "profile_events", tags: [] },
      {
        kind: 10002,
        table: "config_events",
        tags: [["r", "wss://relay.example"]],
      },
      {
        kind: 34550,
        table: "community_events",
        tags: [["d", "privacy-community"]],
      },
      {
        kind: 31555,
        table: "review_events",
        tags: [["d", `30402:${other}:product`]],
      },
    ];
    const stale = entries.map((entry) =>
      makeEvent(
        owner,
        Math.floor(Date.now() / 1000) - 10,
        entry.kind,
        entry.tags
      )
    );
    for (const event of stale) await cacheEvent(event);
    const receipt = await prepare("data", ["content", "preferences"]);
    await execute(receipt);
    const cutoff = Number(
      (
        await db.query(
          "SELECT cutoff FROM privacy_deletion_requests WHERE id=$1",
          [receipt.id]
        )
      ).rows[0].cutoff
    );
    const fresh = entries.map((entry) =>
      makeEvent(owner, cutoff + 1, entry.kind, entry.tags)
    );
    for (const event of fresh) await cacheEvent(event);
    for (const event of stale) await cacheEvent(event);
    await cacheEvents(stale);
    for (let index = 0; index < entries.length; index++) {
      const rows = await db.query(
        `SELECT id FROM ${entries[index]!.table} WHERE pubkey=$1`,
        [owner]
      );
      expect(rows.rows.map((r: { id: string }) => r.id)).toEqual([
        fresh[index]!.id,
      ]);
    }
  });
  it("actual cache/inventory paths cannot recreate deleted stock/history, including concurrent account deletion", async () => {
    const listing = makeEvent(
      owner,
      Math.floor(Date.now() / 1000) - 10,
      30402,
      [
        ["d", "stock"],
        ["quantity", "7"],
        ["size", "large", "3"],
      ]
    );
    await cacheEvent(listing);
    expect(
      (
        await db.query("SELECT * FROM inventory WHERE product_id=$1", [
          listing.id,
        ])
      ).rowCount
    ).toBe(2);
    const receipt = await prepare("account", []);
    await Promise.all([
      execute(receipt),
      cacheEvent(listing),
      cacheEvents([listing]),
      initializeProductEventStock(
        listing.id,
        owner,
        new Map([["_default", 7]])
      ),
    ]);
    await cacheEvent(listing);
    await cacheEvents([listing]);
    await initializeProductEventStock(
      listing.id,
      owner,
      new Map([["_default", 7]])
    );
    expect(
      (
        await db.query("SELECT id FROM product_events WHERE id=$1", [
          listing.id,
        ])
      ).rowCount
    ).toBe(0);
    expect(
      (
        await db.query("SELECT * FROM inventory WHERE product_id=$1", [
          listing.id,
        ])
      ).rowCount
    ).toBe(0);
    expect(
      (
        await db.query("SELECT * FROM inventory_log WHERE product_id=$1", [
          listing.id,
        ])
      ).rowCount
    ).toBe(0);
  });
});
