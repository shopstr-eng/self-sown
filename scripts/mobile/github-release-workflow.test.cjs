const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const yaml = require("yaml");

const workflow = yaml.parse(
  fs.readFileSync(".github/workflows/android-github-release.yml", "utf8")
);
const publish = workflow.jobs.publish.steps.at(-1).run;

test("all release steps have valid shell syntax", () => {
  for (const step of workflow.jobs.publish.steps) {
    const result = spawnSync("bash", ["-n"], { input: step.run });
    assert.equal(result.status, 0, step.name);
  }
});

for (const scenario of ["new", "resume", "bad-digest", "already-published"]) {
  test(`draft-first GitHub release: ${scenario}`, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "github-release-test-"));
    try {
      fs.mkdirSync(path.join(dir, "release-assets"));
      const assets = ["app.apk", "app.aab", "SHA256SUMS"].map((name) => {
        const bytes = Buffer.from(name);
        fs.writeFileSync(path.join(dir, "release-assets", name), bytes);
        return {
          name,
          size: bytes.length,
          state: "uploaded",
          digest:
            "sha256:" + crypto.createHash("sha256").update(bytes).digest("hex"),
        };
      });
      if (scenario === "bad-digest") assets[0].digest = "sha256:wrong";
      const state = {
        exists: scenario !== "new",
        draft: scenario !== "already-published",
        target_commitish: "expected-sha",
        assets: scenario === "new" ? [] : assets,
        uploads: [],
        published: false,
      };
      fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify(state));
      fs.writeFileSync(
        path.join(dir, "gh"),
        `#!/usr/bin/env python3
import sys,json,os,hashlib
from pathlib import Path
p=Path("state.json"); s=json.loads(p.read_text()); a=sys.argv[1:]
if a[:2]==["release","create"]:
    assert not s["exists"]; s["exists"]=True
elif a[:2]==["release","upload"]:
    f=Path(a[-1]); assert not any(x["name"]==f.name for x in s["assets"])
    b=f.read_bytes(); s["uploads"].append(f.name)
    s["assets"].append({"name":f.name,"size":len(b),"state":"uploaded","digest":"sha256:"+hashlib.sha256(b).hexdigest()})
elif a[0]=="api":
    assert not any("/releases/tags/" in x for x in a), "Drafts require numeric release IDs"
    if "--paginate" in a:
        if s["exists"]: print("42")
    elif "--method" in a:
        assert a[a.index("--method")+1]=="PATCH"
        assert len(s["assets"])==3 and s["draft"]
        s["published"]=True; s["draft"]=False
        print(json.dumps({"html_url":"https://example.test/release"}))
    else: print(json.dumps(s))
else: raise Exception("Unexpected gh call")
p.write_text(json.dumps(s))
`
      );
      fs.chmodSync(path.join(dir, "gh"), 0o755);
      const result = spawnSync(
        "bash",
        ["-e", "-o", "pipefail", "-c", publish],
        {
          cwd: dir,
          env: {
            ...process.env,
            PATH: dir + path.delimiter + process.env.PATH,
            GH_REPO: "example/repo",
            VERSION: "0.4.2",
            VERSION_CODE: "55",
            BUILD_SHA: "expected-sha",
            GITHUB_STEP_SUMMARY: path.join(dir, "summary"),
          },
          encoding: "utf8",
        }
      );
      const final = JSON.parse(fs.readFileSync(path.join(dir, "state.json")));
      const success = scenario === "new" || scenario === "resume";
      assert.equal(result.status === 0, success, result.stderr);
      assert.equal(final.published, success);
      assert.equal(final.uploads.length, scenario === "new" ? 3 : 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}
