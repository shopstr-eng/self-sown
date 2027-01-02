#!/usr/bin/env node
/**
 * Fail when schema definitions change without a SCHEMA_VERSION bump.
 * Hash covers initializeTables() plus the mirrored standalone schema files.
 */
import { createHash } from "crypto";
import { readFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lockPath = resolve(root, "db/schema-version.json");
const dbServicePath = resolve(root, "utils/db/db-service.ts");

const schemaFiles = [
  "db/schema.sql",
  "utils/db/regulations-schema.ts",
  "utils/db/farm-map-schema.ts",
  "utils/db/mobile-notification-schema.ts",
  "utils/privacy/schema.ts",
];

function extractInitializeTables(source) {
  const start = source.indexOf("async function initializeTables()");
  if (start < 0) {
    throw new Error("initializeTables() not found in utils/db/db-service.ts");
  }
  const next = source.indexOf("\nexport async function", start + 1);
  const end = next < 0 ? source.length : next;
  return source.slice(start, end);
}

function currentVersion(source) {
  const match = source.match(/export const SCHEMA_VERSION = (\d+)/);
  if (!match) {
    throw new Error("SCHEMA_VERSION export not found");
  }
  return Number(match[1]);
}

function schemaHash(dbService) {
  const hash = createHash("sha256");
  hash.update(extractInitializeTables(dbService));
  for (const file of schemaFiles) {
    hash.update(file);
    hash.update(readFileSync(resolve(root, file)));
  }
  return hash.digest("hex");
}

const dbService = readFileSync(dbServicePath, "utf8");
const version = currentVersion(dbService);
const hash = schemaHash(dbService);
const write = process.argv.includes("--write");

if (write) {
  const { writeFileSync } = await import("fs");
  writeFileSync(
    lockPath,
    `${JSON.stringify({ version, sha256: hash }, null, 2)}\n`
  );
  console.log(`Wrote ${lockPath} version=${version}`);
  process.exit(0);
}

let lock;
try {
  lock = JSON.parse(readFileSync(lockPath, "utf8"));
} catch {
  console.error(
    `Missing ${lockPath}. Run: node scripts/check-schema-version.mjs --write`
  );
  process.exit(1);
}

if (lock.version !== version) {
  console.error(
    `SCHEMA_VERSION is ${version} but db/schema-version.json records ${lock.version}. Bump both together.`
  );
  process.exit(1);
}

if (lock.sha256 !== hash) {
  console.error(
    "Schema definitions changed without a SCHEMA_VERSION bump.\n" +
      `Current hash ${hash}\nLocked hash  ${lock.sha256}\n` +
      "Bump SCHEMA_VERSION in utils/db/db-service.ts, then run:\n" +
      "  node scripts/check-schema-version.mjs --write"
  );
  process.exit(1);
}

console.log(`Schema version ${version} matches locked definitions`);
