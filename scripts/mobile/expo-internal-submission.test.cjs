const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const yaml = require("yaml");

const config = JSON.parse(fs.readFileSync("apps/mobile/eas.json", "utf8"));
const workflow = yaml.parse(
  fs.readFileSync(
    "apps/mobile/.eas/workflows/submit-android-internal.yml",
    "utf8"
  )
);
const job = workflow.jobs.submit_android;

test("submission is manual, pins the verified build, and only targets internal testing", () => {
  assert.equal(workflow.on, undefined);
  assert.equal(job.type, "submit");
  assert.equal(job.params.build_id, "44a9282a-7adf-46fa-88e0-58b3cea21ef5");
  assert.deepEqual(config.submit[job.params.profile], {
    android: { track: "internal", releaseStatus: "completed" },
  });
});

test("submission supplies the production configuration instead of assuming build-profile inheritance", () => {
  assert.equal(job.environment, "production");
  for (const key of [
    "MOBILE_APP_VARIANT",
    "EAS_PROJECT_ID",
    "EXPO_PUBLIC_API_BASE_URL",
  ]) {
    assert.equal(job.env[key], config.build.production.env[key], key);
  }
});

test("the submission environment resolves the actual production Expo project", () => {
  const result = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import c from './apps/mobile/app.config.ts'; console.log(JSON.stringify({projectId:c.extra.eas.projectId,variant:c.extra.appVariant,package:c.android.package}));",
    ],
    { encoding: "utf8", env: { PATH: process.env.PATH, ...job.env } }
  );
  assert.deepEqual(JSON.parse(result), {
    projectId: "0b827bc9-9288-4747-b7d3-b811bb384860",
    variant: "production",
    package: "com.selfsown.mobile",
  });
});
