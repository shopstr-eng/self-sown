import { readFileSync } from "fs";
import { resolve } from "path";

test("vendor app map pin screen exists and does not add a buyer farm map tab", () => {
  const pin = readFileSync(
    resolve(__dirname, "../../apps/mobile/app/(tabs)/settings/map-pin.tsx"),
    "utf8"
  );
  const claims = readFileSync(
    resolve(
      __dirname,
      "../../apps/mobile/components/farm-map/claim-suggestions.tsx"
    ),
    "utf8"
  );
  const tabs = readFileSync(
    resolve(__dirname, "../../apps/mobile/app/(tabs)/_layout.tsx"),
    "utf8"
  );
  expect(pin).toContain("Map pin");
  expect(claims).toContain("Claim this pin");
  expect(tabs).not.toContain("farms");
});
