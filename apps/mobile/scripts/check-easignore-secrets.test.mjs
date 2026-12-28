import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  findUncoveredSecretFiles,
  formatUncoveredSecretFiles,
} from "./check-easignore-secrets.mjs";

async function createRepo() {
  const root = await mkdtemp(path.join(os.tmpdir(), "easignore-test-"));
  const initialized = spawnSync("git", ["-C", root, "init", "--quiet"], {
    encoding: "utf8",
  });
  assert.equal(initialized.status, 0);
  await writeFile(
    path.join(root, ".gitignore"),
    "apps/mobile/keys/signing-key.p8\nordinary.json\n"
  );
  await writeFile(path.join(root, ".easignore"), "# EAS archive exclusions\n");
  await mkdir(path.join(root, "apps/mobile/keys"), { recursive: true });
  await writeFile(
    path.join(root, "apps/mobile/keys/signing-key.p8"),
    "PRIVATE-KEY-CONTENTS-MUST-NOT-APPEAR"
  );
  await writeFile(path.join(root, "ordinary.json"), "not a credential");
  return root;
}

test("reports uncovered gitignored signing files by filename only", async () => {
  const root = await createRepo();
  try {
    assert.deepEqual(await findUncoveredSecretFiles(root), [
      "apps/mobile/keys/signing-key.p8",
    ]);

    const diagnostic = formatUncoveredSecretFiles(
      await findUncoveredSecretFiles(root)
    );
    assert.match(diagnostic, /apps\/mobile\/keys\/signing-key\.p8/);
    assert.doesNotMatch(diagnostic, /PRIVATE-KEY-CONTENTS-MUST-NOT-APPEAR/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("accepts secret-like files covered by .easignore and ignores ordinary files", async () => {
  const root = await createRepo();
  try {
    await writeFile(
      path.join(root, ".easignore"),
      "# EAS archive exclusions\n*.p8\n"
    );
    assert.deepEqual(await findUncoveredSecretFiles(root), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
