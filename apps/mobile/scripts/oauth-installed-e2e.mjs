#!/usr/bin/env node
// No credentials, page sources, screenshots, callback URLs or driver responses
// are recorded. Provider authentication stays on the operator's device.
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { writeFile } from "node:fs/promises";

const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Device {
  constructor(endpoint, session, platform, appId) {
    const url = new URL(endpoint);
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.protocol !== "http:" ||
      url.username ||
      url.password
    ) {
      throw new Error(
        "Use a loopback HTTP Appium server, through an SSH tunnel if remote."
      );
    }
    if (!/^[a-zA-Z0-9-]+$/.test(session))
      throw new Error("Invalid Appium session id.");
    this.base = `${endpoint.replace(/\/$/, "")}/session/${session}`;
    this.platform = platform;
    this.appId = appId;
  }

  async request(method, path, body) {
    try {
      const response = await fetch(`${this.base}${path}`, {
        method,
        headers: { "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(35_000),
      });
      const { value } = await response.json();
      if (!response.ok || value?.error) throw new Error();
      return value;
    } catch {
      // Appium error messages can embed browser URLs, emails and page source.
      throw new Error("Device command failed; inspect the device privately.");
    }
  }

  command(script, args = {}) {
    return this.request("POST", "/execute/sync", {
      script: `mobile: ${script}`,
      args: [args],
    });
  }

  async find(label, using = "accessibility id") {
    const elements = await this.request("POST", "/elements", {
      using,
      value: label,
    });
    for (const element of elements) {
      const id = element[ELEMENT];
      if (await this.request("GET", `/element/${id}/displayed`)) return id;
    }
    return null;
  }

  async enabled(label) {
    const id = await this.find(label);
    return Boolean(id && (await this.request("GET", `/element/${id}/enabled`)));
  }

  async wait(check, message, timeout = 30_000) {
    const end = Date.now() + timeout;
    do {
      if (await check()) return;
      await delay(350);
    } while (Date.now() < end);
    throw new Error(message);
  }

  async tap(label) {
    const id = await this.find(label);
    if (!id) throw new Error("Required app control was not visible.");
    await this.request("POST", `/element/${id}/click`, {});
  }

  async activate() {
    await this.command(
      "activateApp",
      this.platform === "ios" ? { bundleId: this.appId } : { appId: this.appId }
    );
  }

  async terminate() {
    await this.command(
      "terminateApp",
      this.platform === "ios" ? { bundleId: this.appId } : { appId: this.appId }
    );
  }

  async link(path) {
    const url = `selfsown://${path}`;
    await this.command(
      "deepLink",
      this.platform === "ios"
        ? { url, bundleId: this.appId }
        : { url, package: this.appId }
    );
  }

  async ready() {
    await this.wait(
      async () =>
        (await this.enabled("Sign in with Google")) &&
        (await this.enabled("Sign in with Apple")) &&
        (await this.enabled("Sign in with Email")),
      "Sign-in controls stayed stuck, disappeared, or an unexpected session was restored."
    );
  }

  async signedOut() {
    await this.link("sign-in");
    await this.ready();
    // Catch a late completion that would replace the sign-in menu after it appears.
    await delay(2000);
    await this.ready();
  }

  async start(provider, repeat = false) {
    await this.ready();
    const label = `Sign in with ${provider === "google" ? "Google" : "Apple"}`;
    if (!repeat) return this.tap(label);
    const id = await this.find(label);
    const { x, y, width, height } = await this.request(
      "GET",
      `/element/${id}/rect`
    );
    const actions = [
      {
        type: "pointerMove",
        duration: 0,
        x: Math.round(x + width / 2),
        y: Math.round(y + height / 2),
      },
    ];
    for (let i = 0; i < 4; i++) {
      actions.push(
        { type: "pointerDown", button: 0 },
        { type: "pause", duration: 35 },
        { type: "pointerUp", button: 0 },
        { type: "pause", duration: 35 }
      );
    }
    await this.request("POST", "/actions", {
      actions: [
        {
          type: "pointer",
          id: "finger",
          parameters: { pointerType: "touch" },
          actions,
        },
      ],
    });
  }

  async cancel() {
    if (this.platform === "android") {
      await this.request("POST", "/back", {});
    } else {
      const label = (await this.find("Cancel")) ? "Cancel" : "Done";
      await this.tap(label);
    }
    // Do not deep-link or relaunch here: that could hide a stuck browser sheet.
    await this.ready();
  }

  async background() {
    await this.command(
      this.platform === "ios" ? "pressButton" : "pressKey",
      this.platform === "ios" ? { name: "home" } : { keycode: 3 }
    );
    await delay(3000);
    await this.activate();
  }

  async identity(expected) {
    await this.link("settings/account");
    await this.wait(async () => {
      const id = await this.find(
        '//*[@resource-id="seller-public-key" or @name="seller-public-key"]',
        "xpath"
      );
      if (!id) return false;
      const text =
        this.platform === "ios"
          ? await this.request("GET", `/element/${id}/attribute/label`)
          : await this.request("GET", `/element/${id}/text`);
      if (text !== expected)
        throw new Error("Wrong seller account was signed in.");
      return true;
    }, "Sign-in did not reach the expected seller account.");
  }

  async logout() {
    await this.link("");
    for (let i = 0; i < 20; i++) {
      if (await this.find("Sign out")) {
        await this.tap("Sign out");
        await this.ready();
        return;
      }
      if (this.platform === "ios") {
        await this.command("swipe", { direction: "up" });
      } else {
        const { width, height } = await this.request("GET", "/window/rect");
        await this.command("swipeGesture", {
          left: 10,
          top: Math.round(height * 0.2),
          width: width - 20,
          height: Math.round(height * 0.6),
          direction: "up",
          percent: 0.8,
        });
      }
    }
    throw new Error("Could not reach the app's Sign out control.");
  }
}

export async function runMatrix(device, provider, accounts, pause, record) {
  const complete = async (account) => {
    await pause(
      `Complete ${provider} sign-in as test account ${account} on the device. ` +
        "Do not enter credentials here. Press Enter only after the app returns."
    );
    await device.identity(accounts[account]);
  };
  const retry = async () => {
    await device.start(provider);
    await complete("A");
    await device.logout();
  };
  const scenario = async (name, run) => {
    const observation = await run();
    record(provider, name, observation);
  };

  await device.signedOut();
  await scenario("browser cancellation and retry", async () => {
    await device.start(provider);
    await pause(
      "On the device, accept any OS browser permission prompt. Leave provider sign-in " +
        "open without authorizing. Press Enter here."
    );
    await device.cancel();
    await retry();
  });
  await scenario("background/foreground and retry", async () => {
    await device.start(provider);
    await pause(
      "Leave provider sign-in open without authorizing, then press Enter."
    );
    await device.background();
    await pause(
      "If the provider sheet survived, cancel it on the device. Press Enter when back in the app."
    );
    await device.ready();
    await retry();
  });
  await scenario("background/foreground and completion", async () => {
    await device.start(provider);
    await pause(
      "Leave provider sign-in open without authorizing, then press Enter."
    );
    await device.background();
    await pause(
      "If the OS closed sign-in, press Enter now. Otherwise complete sign-in as " +
        "test account A on the device, then press Enter after returning to the app."
    );
    if (await device.enabled("Sign in with Google")) {
      await device.ready();
      await retry();
    } else {
      await device.identity(accounts.A);
      await device.logout();
    }
  });
  await scenario("process interruption and late callback", async () => {
    await device.start(provider);
    await pause(
      "Leave provider sign-in open without authorizing, then press Enter."
    );
    await device.terminate();
    let outcome;
    do {
      outcome = await pause(
        "Try completing the OLD browser sign-in as test account A on the device. " +
          "If the OS closed that browser sheet, leave it closed. " +
          "Type completed or closed, then press Enter."
      );
    } while (!["completed", "closed"].includes(outcome));
    await device.activate();
    await device.signedOut();
    await retry();
    return outcome === "completed"
      ? "Late callback rejected after process loss"
      : "OS closed browser; late-callback delivery not exercised";
  });
  await scenario("repeated taps and retry", async () => {
    await device.start(provider, true);
    await pause("Leave the provider sign-in sheet open, then press Enter.");
    await device.cancel();
    // A second browser sheet must not remain, and the single-flight lock must release.
    await retry();
  });
  await scenario("account switch and persisted identity", async () => {
    await retry(); // Establish A before switching to B.
    await device.start(provider);
    await pause(
      "Leave account A's provider sheet open without authorizing, then press Enter."
    );
    await device.cancel();
    await device.start(provider);
    await complete("B");
    await device.terminate();
    await device.activate();
    await device.identity(accounts.B);
    await device.logout();
    await device.terminate();
    await device.activate();
    await device.signedOut();
  });
}

async function main() {
  const [
    platform,
    session,
    appId,
    buildLabel,
    googleA,
    googleB,
    appleA,
    appleB,
  ] = process.argv.slice(2);
  if (
    !["ios", "android"].includes(platform) ||
    !session ||
    !/^com\.selfsown\.mobile(?:\.staging)?$/.test(appId ?? "") ||
    !buildLabel ||
    ![googleA, googleB, appleA, appleB].every((key) =>
      /^npub1[023456789acdefghjklmnpqrstuvwxyz]{58}$/.test(key ?? "")
    ) ||
    googleA === googleB ||
    appleA === appleB
  ) {
    throw new Error(
      "Usage: node apps/mobile/scripts/oauth-installed-e2e.mjs " +
        "<ios|android> <appium-session-id> <app-id> <installed-build-label> " +
        "<google-A-npub> <google-B-npub> <apple-A-npub> <apple-B-npub>. Public npubs only."
    );
  }
  if (!process.stdin.isTTY)
    throw new Error(
      "An operator on the device is required for secure provider sign-in."
    );
  const device = new Device(
    process.env.APPIUM_URL ?? "http://127.0.0.1:4723",
    session,
    platform,
    appId
  );
  const terminal = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const report = {
    platform,
    appId,
    buildLabel,
    started: new Date().toISOString(),
    status: "incomplete",
    checks: [],
  };
  const saveReport = async () => {
    if (process.env.OAUTH_E2E_REPORT) {
      await writeFile(
        process.env.OAUTH_E2E_REPORT,
        `${JSON.stringify(report, null, 2)}\n`,
        { mode: 0o600 }
      );
    }
  };
  try {
    // Invalidate an earlier successful report before any operator pause.
    await saveReport();
    await terminal.question(
      "Use only dedicated test accounts and a release/preview build with the real HTTPS " +
        "OAuth backend. Disable Appium request/response logging and all recording. " +
        "Sign out in the app; keep both provider test accounts available. Press Enter to begin."
    );
    const capabilities = await device.request("GET", "");
    const caps = capabilities.capabilities ?? capabilities;
    if (String(caps.platformName).toLowerCase() !== platform)
      throw new Error("Device platform mismatch.");
    for (const [provider, A, B] of [
      ["google", googleA, googleB],
      ["apple", appleA, appleB],
    ]) {
      await runMatrix(
        device,
        provider,
        { A, B },
        (message) => terminal.question(`${message}\n`),
        (provider, scenario, observation) => {
          report.checks.push({
            provider,
            scenario,
            status: "passed",
            ...(observation ? { observation } : {}),
          });
          console.log(`PASS ${provider}: ${scenario}`);
        }
      );
    }
    if (
      report.checks.some((check) =>
        check.observation?.includes("not exercised")
      )
    ) {
      throw new Error(
        "Process interruption recovered, but late-callback delivery was not exercised. " +
          "The matrix remains incomplete; repeat on a device that keeps the browser available."
      );
    }
    report.status = "passed";
  } finally {
    terminal.close();
    report.finished = new Date().toISOString();
    // Caller chooses a private, ignored output path. No public account identifiers.
    await saveReport();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
