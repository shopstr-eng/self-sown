/** @jest-environment node */

import { spawnSync } from "child_process";
import { resolve } from "path";

describe("schema version CI check", () => {
  it("fails when schema definitions drift without a version bump", () => {
    const result = spawnSync(
      process.execPath,
      [resolve(process.cwd(), "scripts/check-schema-version.mjs")],
      { encoding: "utf8" }
    );
    if (result.status !== 0) {
      throw new Error(result.stderr || result.stdout || "schema check failed");
    }
    expect(result.stdout).toMatch(
      /Schema version \d+ matches locked definitions/
    );
  });
});
