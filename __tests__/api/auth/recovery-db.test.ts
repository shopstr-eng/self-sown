/** @jest-environment node */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import CryptoJS from "crypto-js";
import type { NextApiRequest, NextApiResponse } from "next";
import requestRecovery from "@/pages/api/auth/request-recovery";
import verifyRecovery from "@/pages/api/auth/verify-recovery-token";
import resetPassword from "@/pages/api/auth/reset-password";
import { ensureTablesInitialized, getDbPool } from "@/utils/db/db-service";
import {
  encryptNsecWithRecoveryKey,
  hashRecoveryKey,
} from "@/utils/auth/recovery";
import {
  decryptEmailNsec,
  verifyPassword,
} from "@/utils/auth/credential-crypto";
import { sendRecoveryEmail } from "@/utils/email/email-service";

jest.setTimeout(60000);

jest.mock("@/utils/email/email-service", () => ({
  sendRecoveryEmail: jest.fn(),
}));
jest.mock("@/utils/auth/rate-limit", () => ({
  recoveryRequestLimiter: jest.fn(() => true),
  recoveryVerifyLimiter: jest.fn(() => true),
  recoveryResetLimiter: jest.fn(() => true),
}));
jest.mock("@/utils/server/content-moderation", () => ({
  setModerationDecisionStore: jest.fn(),
  assertPublicEventAllowed: jest.fn(),
  filterAllowedPublicEvents: jest.fn(async (events) => events),
}));

const describeDb = process.env.RECOVERY_TEST_DATABASE_URL
  ? describe
  : describe.skip;
const email = "recovery-test@example.invalid";
const pubkey = "a".repeat(64);
const nsec = "nsec1synthetic-recovery-test";
const recoveryKey = "synthetic-recovery-key";
const password = "new synthetic password";
type Handler = typeof requestRecovery;
async function call(handler: Handler, body: object) {
  const result = { status: 0, body: {} as Record<string, unknown> };
  const res = {
    status(code: number) {
      result.status = code;
      return this;
    },
    json(value: Record<string, unknown>) {
      result.body = value;
      return this;
    },
    setHeader: jest.fn(),
  };
  await handler(
    {
      method: "POST",
      body,
      headers: { host: "example.invalid" },
    } as NextApiRequest,
    res as unknown as NextApiResponse
  );
  return result;
}

describeDb("recovery handlers against isolated PostgreSQL", () => {
  let db: ReturnType<typeof getDbPool>;
  let encryptedRecovery: string;
  let savedSecret: string | undefined;
  let restoreKdf: () => void;
  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.RECOVERY_TEST_DATABASE_URL!;
    savedSecret = process.env.AUTH_ENCRYPTION_KEY;
    // Synthetic key only; never use an ambient credential in these tests.
    process.env.AUTH_ENCRYPTION_KEY = randomBytes(32).toString("hex");
    await ensureTablesInitialized();
    db = getDbPool();
    // Derive each exact synthetic key/salt/work-factor combination for real
    // once. Repeated fixtures reuse that deterministic result, not a reduced
    // work factor or fake ciphertext. AES and v2 credential KDFs remain real.
    const derive = CryptoJS.PBKDF2.bind(CryptoJS);
    const derived = new Map<string, ReturnType<typeof derive>>();
    const spy = jest
      .spyOn(CryptoJS, "PBKDF2")
      .mockImplementation((key, salt, options) => {
        if (
          typeof key !== "string" ||
          typeof salt !== "string" ||
          options?.hasher
        ) {
          return derive(key, salt, options);
        }
        const cacheKey = JSON.stringify([
          key,
          salt,
          options?.keySize,
          options?.iterations,
        ]);
        let result = derived.get(cacheKey);
        if (!result) {
          result = derive(key, salt, options);
          derived.set(cacheKey, result);
        }
        return result.clone();
      });
    restoreKdf = () => spy.mockRestore();
    encryptedRecovery = encryptNsecWithRecoveryKey(nsec, recoveryKey);
  }, 60000);
  afterAll(async () => {
    restoreKdf?.();
    if (savedSecret === undefined) delete process.env.AUTH_ENCRYPTION_KEY;
    else process.env.AUTH_ENCRYPTION_KEY = savedSecret;
    await db?.end();
  });

  describe.each([
    "runtime bootstrap",
    "legacy email/token",
    "self-host schema",
  ])("%s", (format) => {
    beforeAll(async () => {
      if (format !== "runtime bootstrap") {
        await db.query("DROP TABLE account_recovery_tokens");
        const schema = readFileSync("db/schema.sql", "utf8");
        const ddl = schema.match(
          /CREATE TABLE IF NOT EXISTS account_recovery_tokens \([\s\S]*?\);/
        )![0];
        await db.query(ddl);
        if (format === "legacy email/token") {
          // Deployed tables may have gained this unused nullable column.
          await db.query(
            "ALTER TABLE account_recovery_tokens ADD COLUMN token_hash VARCHAR(255)"
          );
        }
      }
    });
    beforeEach(async () => {
      jest.clearAllMocks();
      await db.query(
        "TRUNCATE account_recovery_tokens, account_recovery, email_auth"
      );
      await db.query(
        `INSERT INTO account_recovery(pubkey,email,recovery_key_hash,recovery_encrypted_nsec,auth_type)
         VALUES($1,$2,$3,$4,'email')`,
        [pubkey, email, hashRecoveryKey(recoveryKey), encryptedRecovery]
      );
      await db.query(
        "INSERT INTO email_auth(email,pubkey,password_hash,encrypted_nsec) VALUES($1,$2,'old hash','old ciphertext')",
        [email, pubkey]
      );
    });
    async function issue() {
      expect((await call(requestRecovery, { email })).status).toBe(200);
      const link = jest.mocked(sendRecoveryEmail).mock.calls.at(-1)![1];
      return new URL(link).searchParams.get("token")!;
    }
    async function insert(token: string, expiry = "1 hour", used = false) {
      await db.query(
        "INSERT INTO account_recovery_tokens(email,token,expires_at,used) VALUES($1,$2,now()+$3::interval,$4)",
        [email, token, expiry, used]
      );
    }
    async function credentials() {
      return (
        await db.query(
          "SELECT password_hash,encrypted_nsec FROM email_auth WHERE email=$1",
          [email]
        )
      ).rows[0];
    }

    it("requests, verifies, resets and rejects reuse without changing the identity", async () => {
      const token = await issue();
      expect(token).toMatch(/^[a-z0-9]{64}$/);
      expect(await call(verifyRecovery, { token })).toEqual({
        status: 200,
        body: { success: true, email, authType: "email" },
      });
      expect(
        await call(resetPassword, { token, recoveryKey, newPassword: password })
      ).toEqual({
        status: 200,
        body: { success: true, nsec, pubkey, authType: "email" },
      });
      const row = await credentials();
      expect(row.encrypted_nsec).toMatch(/^v2:/);
      expect(verifyPassword(email, password, row.password_hash).ok).toBe(true);
      expect(decryptEmailNsec(row.encrypted_nsec, email, password).nsec).toBe(
        nsec
      );
      expect((await call(verifyRecovery, { token })).status).toBe(400);
      expect(
        (
          await call(resetPassword, {
            token,
            recoveryKey,
            newPassword: "reuse",
          })
        ).status
      ).toBe(400);
      expect(await credentials()).toEqual(row);
    });

    it("keeps a previously issued token usable after bootstrap DDL runs again", async () => {
      await insert("previously-issued");
      // Replay the exact runtime table block, not a hand-copied definition.
      const source = readFileSync("utils/db/db-service.ts", "utf8");
      const ddl = source.match(
        /CREATE TABLE IF NOT EXISTS account_recovery_tokens \([\s\S]*?-- Recovery email verifications table/
      )![0];
      await db.query(ddl.replace("-- Recovery email verifications table", ""));
      expect(
        (await call(verifyRecovery, { token: "previously-issued" })).status
      ).toBe(200);
      expect(
        (
          await call(resetPassword, {
            token: "previously-issued",
            recoveryKey,
            newPassword: password,
          })
        ).status
      ).toBe(200);
    });

    it.each([
      ["expired", "-1 hour", false],
      ["used", "1 hour", true],
    ] as const)(
      "rejects %s tokens for both verification and reset",
      async (token, expiry, used) => {
        await insert(token, expiry, used);
        expect((await call(verifyRecovery, { token })).status).toBe(400);
        expect(
          (
            await call(resetPassword, {
              token,
              recoveryKey,
              newPassword: password,
            })
          ).status
        ).toBe(400);
        expect(await credentials()).toEqual({
          password_hash: "old hash",
          encrypted_nsec: "old ciphertext",
        });
      }
    );

    it("rejects an unknown token and a wrong recovery key without consuming a valid token", async () => {
      const token = await issue();
      expect((await call(verifyRecovery, { token: "unknown" })).status).toBe(
        400
      );
      expect(
        (
          await call(resetPassword, {
            token: "unknown",
            recoveryKey,
            newPassword: password,
          })
        ).status
      ).toBe(400);
      expect(
        (
          await call(resetPassword, {
            token,
            recoveryKey: "wrong",
            newPassword: password,
          })
        ).status
      ).toBe(400);
      expect((await call(verifyRecovery, { token })).status).toBe(200);
    });

    it("does not disclose unknown emails and supersedes an earlier request", async () => {
      const first = await issue();
      await issue();
      expect((await call(verifyRecovery, { token: first })).status).toBe(400);
      const unknown = await call(requestRecovery, {
        email: "unknown@example.invalid",
      });
      expect(unknown).toEqual(await call(requestRecovery, { email }));
      expect(sendRecoveryEmail).toHaveBeenCalledTimes(3);
    });

    it("serializes overlapping requests per recovery identity", async () => {
      const otherEmail = "other-recovery-test@example.invalid";
      const otherPubkey = "b".repeat(64);
      await db.query(
        `INSERT INTO account_recovery(pubkey,email,recovery_key_hash,recovery_encrypted_nsec,auth_type)
         VALUES($1,$2,$3,$4,'email')`,
        [
          otherPubkey,
          otherEmail,
          hashRecoveryKey(recoveryKey),
          encryptedRecovery,
        ]
      );

      const beforeConcurrentRequests =
        jest.mocked(sendRecoveryEmail).mock.calls.length;
      const responses = await Promise.all([
        call(requestRecovery, { email }),
        call(requestRecovery, { email }),
        call(requestRecovery, { email: otherEmail }),
      ]);
      expect(responses.map(({ status }) => status)).toEqual([200, 200, 200]);

      const issuedRequests = jest
        .mocked(sendRecoveryEmail)
        .mock.calls.slice(beforeConcurrentRequests);
      const tokensFor = (targetEmail: string) =>
        issuedRequests
          .filter(([sentEmail]) => sentEmail === targetEmail)
          .map(([, link]) => new URL(link).searchParams.get("token")!);
      const sameAccountTokens = tokensFor(email);
      const otherAccountTokens = tokensFor(otherEmail);
      expect(sameAccountTokens).toHaveLength(2);
      expect(otherAccountTokens).toHaveLength(1);
      expect(
        (
          await Promise.all(
            sameAccountTokens.map((token) => call(verifyRecovery, { token }))
          )
        )
          .map(({ status }) => status)
          .sort()
      ).toEqual([200, 400]);

      expect(
        (await call(verifyRecovery, { token: otherAccountTokens[0] })).status
      ).toBe(200);
      for (const targetEmail of [email, otherEmail]) {
        expect(
          (
            await db.query(
              "SELECT COUNT(*)::int AS count FROM account_recovery_tokens WHERE email=$1 AND used=FALSE AND expires_at>NOW()",
              [targetEmail]
            )
          ).rows[0].count
        ).toBe(1);
      }
    });

    it("allows only one simultaneous reset", async () => {
      const token = await issue();
      const results = await Promise.all([
        call(resetPassword, { token, recoveryKey, newPassword: password }),
        call(resetPassword, {
          token,
          recoveryKey,
          newPassword: "other password",
        }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    });

    it("rolls back reset if the credential encryption secret is missing", async () => {
      const token = await issue();
      const secret = process.env.AUTH_ENCRYPTION_KEY;
      const log = jest.spyOn(console, "error").mockImplementation(() => {});
      delete process.env.AUTH_ENCRYPTION_KEY;
      try {
        expect(
          (
            await call(resetPassword, {
              token,
              recoveryKey,
              newPassword: password,
            })
          ).status
        ).toBe(500);
      } finally {
        process.env.AUTH_ENCRYPTION_KEY = secret;
        log.mockRestore();
      }
      expect(await credentials()).toEqual({
        password_hash: "old hash",
        encrypted_nsec: "old ciphertext",
      });
      expect((await call(verifyRecovery, { token })).status).toBe(200);
    });

    it("rolls back credential writes if a later recovery write fails", async () => {
      const token = await issue();
      await db.query(`CREATE FUNCTION recovery_test_fail() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'synthetic recovery write failure'; END $$;
        CREATE TRIGGER recovery_test_fail BEFORE UPDATE ON account_recovery
        FOR EACH ROW EXECUTE FUNCTION recovery_test_fail()`);
      const log = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        expect(
          (
            await call(resetPassword, {
              token,
              recoveryKey,
              newPassword: password,
            })
          ).status
        ).toBe(500);
      } finally {
        log.mockRestore();
        await db.query(
          "DROP TRIGGER recovery_test_fail ON account_recovery; DROP FUNCTION recovery_test_fail()"
        );
      }
      expect(await credentials()).toEqual({
        password_hash: "old hash",
        encrypted_nsec: "old ciphertext",
      });
      expect((await call(verifyRecovery, { token })).status).toBe(200);
    });

    it.each(["oauth", "nsec"])(
      "preserves %s recovery without rewriting email credentials",
      async (authType) => {
        await db.query("UPDATE account_recovery SET auth_type=$1", [authType]);
        const token = await issue();
        expect((await call(verifyRecovery, { token })).body.authType).toBe(
          authType
        );
        expect(
          await call(resetPassword, {
            token,
            recoveryKey,
            newPassword: password,
          })
        ).toEqual({
          status: 200,
          body: { success: true, nsec, pubkey, authType },
        });
        expect(await credentials()).toEqual({
          password_hash: "old hash",
          encrypted_nsec: "old ciphertext",
        });
        expect((await call(verifyRecovery, { token })).status).toBe(400);
      }
    );

    it("rejects a mismatched credential identity without consuming the token", async () => {
      const token = await issue();
      await db.query("UPDATE email_auth SET pubkey=$1", ["b".repeat(64)]);
      const log = jest.spyOn(console, "error").mockImplementation(() => {});
      try {
        expect(
          (
            await call(resetPassword, {
              token,
              recoveryKey,
              newPassword: password,
            })
          ).status
        ).toBe(500);
      } finally {
        log.mockRestore();
      }
      expect(await credentials()).toEqual({
        password_hash: "old hash",
        encrypted_nsec: "old ciphertext",
      });
      expect(
        (
          await db.query(
            "SELECT used FROM account_recovery_tokens WHERE token=$1",
            [token]
          )
        ).rows[0].used
      ).toBe(false);
    });

    it("fails closed for ambiguous or missing recovery identities", async () => {
      const token = await issue();
      await db.query(
        `INSERT INTO account_recovery(pubkey,email,recovery_key_hash,recovery_encrypted_nsec,auth_type)
         VALUES($1,$2,$3,$4,'oauth')`,
        [
          "b".repeat(64),
          email,
          hashRecoveryKey("another key"),
          encryptedRecovery,
        ]
      );
      expect((await call(verifyRecovery, { token })).status).toBe(400);
      expect(
        (
          await call(resetPassword, {
            token,
            recoveryKey,
            newPassword: password,
          })
        ).status
      ).toBe(400);
      await call(requestRecovery, { email });
      expect(sendRecoveryEmail).toHaveBeenCalledTimes(1);
      await db.query("DELETE FROM account_recovery");
      expect((await call(verifyRecovery, { token })).status).toBe(400);
      expect(
        (
          await call(resetPassword, {
            token,
            recoveryKey,
            newPassword: password,
          })
        ).status
      ).toBe(400);
    });
  });

  it("does not automatically convert or delete incompatible hash-only tokens", async () => {
    await db.query(`DROP TABLE account_recovery_tokens;
      CREATE TABLE account_recovery_tokens (
        id SERIAL PRIMARY KEY, pubkey VARCHAR(64) NOT NULL,
        token_hash VARCHAR(255) NOT NULL, expires_at TIMESTAMP NOT NULL,
        used BOOLEAN DEFAULT FALSE, created_at TIMESTAMP DEFAULT now()
      );
      INSERT INTO account_recovery_tokens(pubkey,token_hash,expires_at)
      VALUES('${pubkey}','synthetic-hash',now()+interval '1 hour')`);
    const before = (await db.query("SELECT * FROM account_recovery_tokens"))
      .rows;
    const source = readFileSync("utils/db/db-service.ts", "utf8");
    const ddl = source.match(
      /CREATE TABLE IF NOT EXISTS account_recovery_tokens \([\s\S]*?-- Recovery email verifications table/
    )![0];
    await db.query(ddl.replace("-- Recovery email verifications table", ""));
    expect(
      (await db.query("SELECT * FROM account_recovery_tokens")).rows
    ).toEqual(before);
    expect(
      (
        await db.query(
          "SELECT column_name FROM information_schema.columns WHERE table_name='account_recovery_tokens' AND column_name IN ('email','token')"
        )
      ).rows
    ).toEqual([]);
  });
});
