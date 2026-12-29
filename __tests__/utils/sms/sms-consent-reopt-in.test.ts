/**
 * @jest-environment node
 */

import type { IMemoryDb } from "pg-mem";

const send = jest.fn(async (_to: string, _body: string) => ({
  ok: true as const,
  sid: "SM1",
}));
jest.mock("@/utils/sms/twilio-client", () => ({
  sendTwilioSms: (to: string, body: string) => send(to, body),
}));

jest.mock("pg", () => {
  const { newDb: makeDb } = require("pg-mem");
  const memDb: IMemoryDb = makeDb({ noAstCoverageCheck: true });
  memDb.public.none(`
    CREATE TABLE sms_user_consents (
      pubkey TEXT PRIMARY KEY,
      opted_in BOOLEAN NOT NULL DEFAULT FALSE,
      phone TEXT,
      consent_text TEXT,
      source TEXT,
      consented_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE sms_phone_consents (
      phone TEXT PRIMARY KEY,
      opted_in BOOLEAN NOT NULL DEFAULT FALSE,
      consent_text TEXT,
      source TEXT,
      consented_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE sms_order_consents (
      order_id TEXT PRIMARY KEY,
      buyer_pubkey TEXT,
      phone TEXT NOT NULL,
      consent_text TEXT NOT NULL,
      source TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE sms_seller_alerts (
      pubkey TEXT PRIMARY KEY,
      phone TEXT,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      consent_text TEXT,
      consented_at TIMESTAMPTZ,
      pending_phone TEXT,
      code_hash TEXT,
      code_expires_at TIMESTAMPTZ,
      code_attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE sms_buyer_opt_outs (
      phone TEXT PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE sms_consent_events (
      id SERIAL PRIMARY KEY,
      pubkey TEXT,
      phone TEXT,
      order_id TEXT UNIQUE,
      opted_in BOOLEAN NOT NULL,
      consent_text TEXT,
      source TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE sms_messages (
      id SERIAL PRIMARY KEY,
      dedupe_key TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sending',
      twilio_sid TEXT,
      error_code INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  const { Pool: MemPool } = memDb.adapters.createPg();
  class WrappedPool {
    private inner: { connect: () => Promise<any>; end?: () => Promise<void> };
    constructor(...args: unknown[]) {
      this.inner = new MemPool(...args);
    }
    on() {
      return this;
    }
    async connect() {
      const raw = await this.inner.connect();
      return {
        release() {
          if (typeof raw.release === "function") raw.release();
        },
        async query(sql: string, params?: unknown[]) {
          if (
            /pg_advisory_xact_lock|CREATE TABLE|ALTER TABLE|CREATE INDEX|CREATE UNIQUE INDEX|CREATE TRIGGER|DROP TRIGGER|DO \$\$|failed_relay_publishes|authed_sellers/i.test(
              sql
            )
          ) {
            return { rows: [], rowCount: 0 };
          }
          return raw.query(sql, params);
        },
      };
    }
    async query(sql: string, params?: unknown[]) {
      const client = await this.connect();
      try {
        return await client.query(sql, params);
      } finally {
        client.release();
      }
    }
    async end() {
      if (typeof this.inner.end === "function") await this.inner.end();
    }
  }
  return { Pool: WrappedPool };
});

process.env.DATABASE_URL = "postgresql://sms:sms@127.0.0.1:5432/sms";

test("opt-out then opt-in restores texts, and website opt-in does not clear STOP", async () => {
  process.env.SMS_ALERTS_ENABLED = "true";
  const sms = await import("@/utils/sms/sms-service");
  await sms.saveBuyerSmsConsent("reopt-1", "+15035550177", "buyer-reopt");
  await sms.saveUserSmsConsent("buyer-reopt", {
    optedIn: false,
    phone: null,
    source: "/settings/user-profile",
  });
  await sms.textBuyerOrderUpdate("reopt-1", "confirmed");
  expect(send).not.toHaveBeenCalled();

  await sms.saveUserSmsConsent("buyer-reopt", {
    optedIn: true,
    phone: "+15035550177",
    source: "/settings/user-profile",
  });
  await sms.textBuyerOrderUpdate("reopt-1", "shipped");
  expect(send).toHaveBeenCalledTimes(1);

  const db = await import("@/utils/db/db-service");
  await db.getDbPool().query(
    `INSERT INTO sms_buyer_opt_outs (phone) VALUES ($1)
     ON CONFLICT (phone) DO NOTHING`,
    ["+15035550177"]
  );
  await sms.saveUserSmsConsent("buyer-reopt", {
    optedIn: true,
    phone: "+15035550177",
    source: "/settings/user-profile",
  });
  send.mockClear();
  await sms.textBuyerOrderUpdate("reopt-1", "completed");
  expect(send).not.toHaveBeenCalled();
});

test("opting in with a new number does not resume texts to an old opted-out number", async () => {
  process.env.SMS_ALERTS_ENABLED = "true";
  const sms = await import("@/utils/sms/sms-service");
  await sms.saveBuyerSmsConsent(
    "old-number-order",
    "+15035550188",
    "buyer-new"
  );
  await sms.saveUserSmsConsent("buyer-new", {
    optedIn: false,
    phone: "+15035550188",
    source: "/settings/user-profile",
  });
  await sms.saveUserSmsConsent("buyer-new", {
    optedIn: true,
    phone: "+15035550199",
    source: "/settings/user-profile",
  });
  send.mockClear();
  await sms.textBuyerOrderUpdate("old-number-order", "confirmed");
  expect(send).not.toHaveBeenCalled();
});

test("legacy order consent is not shown as account-wide opt-in", async () => {
  const sms = await import("@/utils/sms/sms-service");
  await sms.saveBuyerSmsConsent("legacy-order", "+15035550200", "buyer-legacy");
  const consent = await sms.getUserSmsConsent("buyer-legacy");
  expect(consent.optedIn).toBe(false);
  expect(consent.orderOnly).toBe(true);
  expect(consent.phone).toBe("+15035550200");
});

test("STOP records suppression and START clears only that suppression", async () => {
  const sms = await import("@/utils/sms/sms-service");
  const db = await import("@/utils/db/db-service");
  expect(await sms.recordCarrierSmsKeyword("+15035550211", "STOP")).toBe(
    "stop"
  );
  expect(
    (
      await db
        .getDbPool()
        .query("SELECT phone FROM sms_buyer_opt_outs WHERE phone = $1", [
          "+15035550211",
        ])
    ).rows
  ).toHaveLength(1);
  expect(await sms.recordCarrierSmsKeyword("+15035550211", "START")).toBe(
    "start"
  );
  expect(
    (
      await db
        .getDbPool()
        .query("SELECT phone FROM sms_buyer_opt_outs WHERE phone = $1", [
          "+15035550211",
        ])
    ).rows
  ).toHaveLength(0);
  expect((await sms.getUserSmsConsent("never-opted")).optedIn).toBe(false);
  expect(
    await sms.recordCarrierSmsKeyword("+15035550211", "yes, see you then")
  ).toBe("ignore");
  expect(await sms.recordCarrierSmsKeyword("+15035550211", "REVOKE")).toBe(
    "stop"
  );
});

test("verified calendar opt-in restores texts after a website opt-out", async () => {
  process.env.SMS_ALERTS_ENABLED = "true";
  const sms = await import("@/utils/sms/sms-service");
  await sms.saveBuyerSmsConsent(
    "calendar-restore",
    "+15035550222",
    "buyer-cal"
  );
  await sms.saveUserSmsConsent("buyer-cal", {
    optedIn: false,
    phone: "+15035550222",
    source: "/settings/user-profile",
  });
  expect(await sms.userOrPhoneOptedOut(null, "+15035550222")).toBe(true);
  await sms.saveVerifiedPhoneSmsConsent("+15035550222", "/calendar");
  expect(await sms.userOrPhoneOptedOut(null, "+15035550222")).toBe(false);
});

test("verified calendar consent does not clear a carrier STOP", async () => {
  const sms = await import("@/utils/sms/sms-service");
  const db = await import("@/utils/db/db-service");
  await db.getDbPool().query(
    `INSERT INTO sms_buyer_opt_outs (phone) VALUES ($1)
     ON CONFLICT (phone) DO NOTHING`,
    ["+15035550233"]
  );
  await sms.saveVerifiedPhoneSmsConsent("+15035550233", "/calendar");
  expect(await sms.phoneHasCarrierStop("+15035550233")).toBe(true);
});

test("account consent for one number does not block a different opted-in number", async () => {
  process.env.SMS_ALERTS_ENABLED = "true";
  const sms = await import("@/utils/sms/sms-service");
  await sms.saveUserSmsConsent("buyer-multi", {
    optedIn: true,
    phone: "+15035550244",
    source: "/settings/user-profile",
  });
  await sms.saveBuyerSmsConsent(
    "other-number-order",
    "+15035550255",
    "buyer-multi"
  );
  send.mockClear();
  await sms.textBuyerOrderUpdate("other-number-order", "confirmed");
  expect(send).toHaveBeenCalledTimes(1);
});
