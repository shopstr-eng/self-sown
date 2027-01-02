import { spawnSync } from "node:child_process";
import path from "node:path";

describe("migrate-replit-db-to-neon", () => {
  it("dry-runs without connecting", () => {
    const result = spawnSync(
      "pnpm",
      ["exec", "tsx", "scripts/migrate-replit-db-to-neon.ts"],
      {
        cwd: path.resolve(__dirname, "../.."),
        encoding: "utf8",
        env: { ...process.env, CI: "true" },
      }
    );
    expect(result.status).toBe(0);
    expect(result.stderr + result.stdout).toContain("dry run");
    expect(result.stderr + result.stdout).toContain("row count");
  });

  it("refuses --apply in CI", () => {
    const result = spawnSync(
      "pnpm",
      ["exec", "tsx", "scripts/migrate-replit-db-to-neon.ts", "--apply"],
      {
        cwd: path.resolve(__dirname, "../.."),
        encoding: "utf8",
        env: {
          ...process.env,
          CI: "true",
          SOURCE_DATABASE_URL: "postgres://example.invalid/source",
          TARGET_DATABASE_URL: "postgres://example.invalid/target",
        },
      }
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("CI");
  });
});
