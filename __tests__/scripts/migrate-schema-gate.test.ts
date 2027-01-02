/** @jest-environment node */

import { spawnSync } from "node:child_process";
import path from "node:path";
import {
  decideSchemaMigrate,
  shouldSkipRuntimeSchemaInit,
} from "@/utils/db/schema-migrate-gate";

const root = path.resolve(__dirname, "../..");

describe("schema migrate environment gate", () => {
  it("runs only for Vercel production", () => {
    expect(
      decideSchemaMigrate({
        VERCEL: "1",
        VERCEL_ENV: "production",
        DATABASE_URL: "postgres://pooled.example/db",
        DATABASE_URL_UNPOOLED: "postgres://unpooled.example/db",
      })
    ).toEqual({
      action: "run",
      databaseUrl: "postgres://unpooled.example/db",
      unpooled: true,
    });
  });

  it.each(["preview", "development", undefined])(
    "skips Vercel %s builds so they cannot DDL the shared production database",
    (vercelEnv) => {
      const decision = decideSchemaMigrate({
        VERCEL: "1",
        VERCEL_ENV: vercelEnv,
        DATABASE_URL: "postgres://prod.example/db",
      });
      expect(decision.action).toBe("skip");
      if (decision.action === "skip") {
        expect(decision.reason).toMatch(/VERCEL_ENV=/);
        expect(decision.reason).toMatch(/production/);
      }
    }
  );

  it("fails a production Vercel build with no database URL", () => {
    expect(
      decideSchemaMigrate({ VERCEL: "1", VERCEL_ENV: "production" })
    ).toEqual({
      action: "fail",
      reason:
        "DATABASE_URL or DATABASE_URL_UNPOOLED is required to migrate schema on Vercel production",
    });
  });

  it("lets a local migrate run against DATABASE_URL", () => {
    expect(
      decideSchemaMigrate({ DATABASE_URL: "postgres://localhost/db" })
    ).toEqual({
      action: "run",
      databaseUrl: "postgres://localhost/db",
      unpooled: false,
    });
  });

  it("skips request-path DDL on preview and production Vercel runtimes", () => {
    expect(
      shouldSkipRuntimeSchemaInit({ VERCEL: "1", VERCEL_ENV: "preview" })
    ).toBe(true);
    expect(
      shouldSkipRuntimeSchemaInit({ VERCEL: "1", VERCEL_ENV: "production" })
    ).toBe(true);
    expect(shouldSkipRuntimeSchemaInit({})).toBe(false);
    expect(
      shouldSkipRuntimeSchemaInit({
        VERCEL: "1",
        SS_RUNTIME_SCHEMA_INIT: "1",
      })
    ).toBe(false);
  });

  it("preview migrate script exits 0 without connecting", () => {
    const result = spawnSync(
      "pnpm",
      ["exec", "tsx", "scripts/migrate-schema.ts"],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          VERCEL: "1",
          VERCEL_ENV: "preview",
          DATABASE_URL: "postgres://prod.example.invalid/db",
          DATABASE_URL_UNPOOLED: "postgres://prod-unpooled.example.invalid/db",
        },
      }
    );
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).toMatch(/Skipping schema migrate/);
    expect(result.stdout + result.stderr).toMatch(/preview/);
  });
});
