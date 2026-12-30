const fs = require("node:fs");
const path = require("node:path");
const {
  withAndroidManifest,
  withDangerousMod,
  withInfoPlist,
} = require("expo/config-plugins");

module.exports = function withSecureNetwork(
  config,
  { development = false } = {}
) {
  config = withInfoPlist(config, (mod) => {
    // Replace, don't merge: inherited exception domains must not bypass ATS.
    mod.modResults.NSAppTransportSecurity = {
      NSAllowsArbitraryLoads: false,
      NSAllowsArbitraryLoadsForMedia: false,
      NSAllowsArbitraryLoadsInWebContent: false,
      NSAllowsLocalNetworking: development,
    };
    return mod;
  });
  config = withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0];
    if (!application) throw new Error("Android application manifest missing.");
    application.$["android:usesCleartextTraffic"] = "false";
    application.$["android:networkSecurityConfig"] =
      "@xml/self_sown_network_security";
    return mod;
  });
  return withDangerousMod(config, [
    "android",
    async (mod) => {
      // Main is always strict, even if someone builds Release with dev app config.
      // Only Gradle's debug source set permits Metro/local development traffic.
      for (const [source, allow] of [
        ["main", false],
        ["debug", true],
      ]) {
        const dir = path.join(
          mod.modRequest.platformProjectRoot,
          "app/src",
          source,
          "res/xml"
        );
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, "self_sown_network_security.xml"),
          `<?xml version="1.0" encoding="utf-8"?>\n<network-security-config><base-config cleartextTrafficPermitted="${allow}"><trust-anchors><certificates src="system"/></trust-anchors></base-config></network-security-config>\n`
        );
      }
      return mod;
    },
  ]);
};
