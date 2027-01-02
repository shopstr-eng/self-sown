export type SchemaMigrateEnv = {
  VERCEL?: string;
  VERCEL_ENV?: string;
  DATABASE_URL?: string;
  DATABASE_URL_UNPOOLED?: string;
  SS_RUNTIME_SCHEMA_INIT?: string;
  [key: string]: string | undefined;
};

export type SchemaMigrateDecision =
  | { action: "run"; databaseUrl: string; unpooled: boolean }
  | { action: "skip"; reason: string }
  | { action: "fail"; reason: string };

/**
 * Preview and development Vercel builds share Production's Neon database.
 * Only a production deploy may run DDL. The check lives here so vercel.json
 * cannot bypass it with a shell conditional.
 */
export function decideSchemaMigrate(
  env: SchemaMigrateEnv = process.env
): SchemaMigrateDecision {
  if (env.VERCEL && env.VERCEL_ENV !== "production") {
    return {
      action: "skip",
      reason: `VERCEL_ENV=${env.VERCEL_ENV ?? "unset"}; schema DDL runs only when VERCEL_ENV=production because preview and development share the production database`,
    };
  }

  const unpooled = Boolean(env.DATABASE_URL_UNPOOLED);
  const databaseUrl = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
  if (!databaseUrl) {
    if (env.VERCEL && env.VERCEL_ENV === "production") {
      return {
        action: "fail",
        reason:
          "DATABASE_URL or DATABASE_URL_UNPOOLED is required to migrate schema on Vercel production",
      };
    }
    return {
      action: "skip",
      reason: "DATABASE_URL unset; skipping schema migrate",
    };
  }

  return { action: "run", databaseUrl, unpooled };
}

/** Cold Vercel isolates, including preview, must not run request-path DDL. */
export function shouldSkipRuntimeSchemaInit(
  env: SchemaMigrateEnv = process.env
): boolean {
  return Boolean(env.VERCEL) && env.SS_RUNTIME_SCHEMA_INIT !== "1";
}
