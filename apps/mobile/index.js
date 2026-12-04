// Finish Expo's global polyfills before wrapping them; router also imports Expo.
require("expo");
require("./lib/install-crypto");
require("./lib/network-policy").installNetworkSecurity(
  globalThis,
  __DEV__ === true,
  require("expo/fetch").fetch
);
require("expo-router/entry");
