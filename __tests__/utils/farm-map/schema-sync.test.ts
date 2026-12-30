import { readFileSync } from "fs";
import { resolve } from "path";
import { FARM_MAP_SCHEMA } from "@/utils/db/farm-map-schema";

test("runtime and standalone installations use the same farm map schema", () => {
  const standalone = readFileSync(
    resolve(__dirname, "../../../db/schema.sql"),
    "utf8"
  );
  expect(standalone).toContain(FARM_MAP_SCHEMA.trim());
});
