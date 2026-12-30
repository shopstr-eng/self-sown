/** @jest-environment node */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const mods: Record<string, (mod: any) => any> = {};
jest.mock(
  "expo/config-plugins",
  () => ({
    withInfoPlist: (config: unknown, action: (mod: any) => any) => {
      mods.ios = action;
      return config;
    },
    withAndroidManifest: (config: unknown, action: (mod: any) => any) => {
      mods.manifest = action;
      return config;
    },
    withDangerousMod: (
      config: unknown,
      [, action]: [string, (mod: any) => any]
    ) => {
      mods.android = action;
      return config;
    },
  }),
  { virtual: true }
);

const withSecureNetwork = require("../../apps/mobile/plugins/with-secure-network");

it.each([false, true])(
  "overrides inherited ATS exceptions, development=%s",
  (development) => {
    withSecureNetwork({}, { development });
    const mod = {
      modResults: {
        NSAppTransportSecurity: {
          NSAllowsArbitraryLoads: true,
          NSExceptionDomains: {
            "insecure.example": { NSExceptionAllowsInsecureHTTPLoads: true },
          },
        },
      },
    };
    mods.ios!(mod);
    expect(mod.modResults.NSAppTransportSecurity).toEqual({
      NSAllowsArbitraryLoads: false,
      NSAllowsArbitraryLoadsForMedia: false,
      NSAllowsArbitraryLoadsInWebContent: false,
      NSAllowsLocalNetworking: development,
    });
  }
);

it("enforces main/release Android policy regardless of app variant, with a debug-only override", async () => {
  withSecureNetwork({}, { development: true });
  const application = {
    $: {
      "android:usesCleartextTraffic": "true",
      "android:networkSecurityConfig": "@xml/old",
    },
  };
  mods.manifest!({ modResults: { manifest: { application: [application] } } });
  expect(application.$["android:usesCleartextTraffic"]).toBe("false");
  expect(application.$["android:networkSecurityConfig"]).toBe(
    "@xml/self_sown_network_security"
  );
  const dir = mkdtempSync(path.join(os.tmpdir(), "mobile-network-"));
  try {
    await mods.android!({ modRequest: { platformProjectRoot: dir } });
    const resource = (source: string) =>
      readFileSync(
        path.join(
          dir,
          "app/src",
          source,
          "res/xml/self_sown_network_security.xml"
        ),
        "utf8"
      );
    expect(resource("main")).toContain('cleartextTrafficPermitted="false"');
    expect(resource("main")).not.toMatch(/domain-config|src="user"/);
    expect(resource("debug")).toContain('cleartextTrafficPermitted="true"');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("registers native hardening last so earlier SDK plugins cannot reopen cleartext", () => {
  const config = readFileSync(
    path.join(process.cwd(), "apps/mobile/app.config.ts"),
    "utf8"
  );
  expect(config).toMatch(
    /\["\.\/plugins\/with-secure-network\.js", \{ development: !release \}\],\s*\],/
  );
});
