import { test } from "node:test";
import assert from "node:assert/strict";
import { Device, runMatrix } from "./oauth-installed-e2e.mjs";

function fakeDevice() {
  const calls = [];
  const device = { calls };
  for (const method of [
    "signedOut",
    "start",
    "cancel",
    "background",
    "terminate",
    "activate",
    "ready",
    "identity",
    "logout",
    "enabled",
  ]) {
    device[method] = async (...args) => {
      calls.push([method, ...args]);
      return false;
    };
  }
  return device;
}

// These check the runner, NOT OAuth or OS behavior. Only a device run is E2E evidence.
test("each provider runs all interruptions, retries, and verifies both seller identities", async () => {
  for (const provider of ["google", "apple"]) {
    const device = fakeDevice();
    const results = [];
    await runMatrix(
      device,
      provider,
      { A: "public-A", B: "public-B" },
      async () => "completed",
      (...result) => results.push(result)
    );
    assert.deepEqual(
      results.map(([p, name]) => [p, name]),
      [
        [provider, "browser cancellation and retry"],
        [provider, "background/foreground and retry"],
        [provider, "background/foreground and completion"],
        [provider, "process interruption and late callback"],
        [provider, "repeated taps and retry"],
        [provider, "account switch and persisted identity"],
      ]
    );
    assert.ok(
      device.calls.some(
        ([method, p, repeat]) =>
          method === "start" && p === provider && repeat === true
      )
    );
    assert.equal(
      device.calls.filter(
        ([method, value]) => method === "identity" && value === "public-B"
      ).length,
      2
    );
    const kill = device.calls.findIndex(([method]) => method === "terminate");
    assert.equal(results[3][2], "Late callback rejected after process loss");
    assert.deepEqual(device.calls.slice(kill, kill + 3), [
      ["terminate"],
      ["activate"],
      ["signedOut"],
    ]);
    assert.deepEqual(device.calls.slice(-3), [
      ["terminate"],
      ["activate"],
      ["signedOut"],
    ]);
  }
});

test("resumed browser completion verifies A without starting another browser", async () => {
  const device = fakeDevice();
  device.enabled = async () => false;
  const results = [];
  await runMatrix(
    device,
    "google",
    { A: "public-A", B: "public-B" },
    async () => "closed",
    (...result) => results.push(result)
  );
  assert.match(results[3][2], /not exercised/);
  const secondBackground = device.calls
    .map(([method]) => method)
    .indexOf(
      "background",
      device.calls.findIndex(([method]) => method === "background") + 1
    );
  assert.deepEqual(device.calls.slice(secondBackground, secondBackground + 3), [
    ["background"],
    ["identity", "public-A"],
    ["logout"],
  ]);
});

test("wrong account or stuck controls abort without recording that scenario as passed", async () => {
  for (const failingMethod of ["identity", "cancel", "signedOut"]) {
    const device = fakeDevice();
    device[failingMethod] = async () => {
      throw new Error("test failure");
    };
    const results = [];
    await assert.rejects(
      runMatrix(
        device,
        "google",
        { A: "A", B: "B" },
        async () => {},
        (...result) => results.push(result)
      ),
      /test failure/
    );
    assert.deepEqual(results, []);
  }
});

test("Appium transport must stay on loopback and cannot embed credentials", () => {
  for (const url of [
    "https://remote.example",
    "http://remote.example",
    "http://user:password@localhost:4723",
    "file:///tmp/appium",
  ]) {
    assert.throws(
      () => new Device(url, "session-id", "ios", "com.selfsown.mobile"),
      /loopback/
    );
  }
  assert.doesNotThrow(
    () =>
      new Device(
        "http://127.0.0.1:4723",
        "session-id",
        "ios",
        "com.selfsown.mobile"
      )
  );
});

test("driver errors cannot expose provider response bodies", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: false,
    json: async () => ({ value: { error: "secret-provider-url-and-key" } }),
  });
  try {
    const device = new Device(
      "http://localhost:4723",
      "session-id",
      "ios",
      "com.selfsown.mobile"
    );
    await assert.rejects(
      device.request("GET", ""),
      (error) =>
        error.message === "Device command failed; inspect the device privately."
    );
  } finally {
    globalThis.fetch = original;
  }
});
