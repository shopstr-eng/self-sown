#!/usr/bin/env node
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../.."
);

const SECRET_FILE_PATTERNS = [
  /(?:^|\/)\.env(?:\.[^/]+)?$/i,
  /^apps\/mobile\/keys\/.+/i,
  /(?:^|\/)[^/]*(?:credential|secret)[^/]*\.(?:json|plist|ya?ml|env|pem|key|p8|p12|pfx|jks|keystore|mobileprovision|provisionprofile)$/i,
  /(?:^|\/)[^/]*(?:service[-_.]?account|signing|private[-_.]?key|upload[-_.]?key)[^/]*\.(?:json|ya?ml|pem|key|p8|p12|pfx|jks|keystore|mobileprovision|provisionprofile)$/i,
  /(?:^|\/)(?:google-services\.json|GoogleService-Info\.plist)$/i,
  /\.(?:pem|key|p8|p12|pfx|jks|keystore|mobileprovision|provisionprofile|der|cer|crt)$/i,
];

const SECRET_FILE_CANDIDATES = [
  ".env",
  ".env.local",
  "apps/mobile/credentials.json",
  "apps/mobile/keys/dist-cert.p12",
  "apps/mobile/keys/private-key.pem",
  "apps/mobile/keys/service-account.json",
  "apps/mobile/keys/signing-key.p8",
  "apps/mobile/keys/upload-key.jks",
  "apps/mobile/keys/google-services.json",
  "apps/mobile/keys/GoogleService-Info.plist",
  "credentials.json",
  "service-account.json",
];

function isSecretLikeFile(filePath) {
  return SECRET_FILE_PATTERNS.some((pattern) => pattern.test(filePath));
}

function git(root, args, options = {}) {
  const { allowExitOne = false, ...spawnOptions } = options;
  const result = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...spawnOptions,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !(allowExitOne && result.status === 1)) {
    throw new Error(`git ${args[0]} failed with exit code ${result.status}`);
  }
  return result;
}

async function matchingIgnoreRules(paths, rules) {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "easignore-check-"));
  try {
    git(tempRoot, ["init", "--quiet"]);
    await writeFile(path.join(tempRoot, ".gitignore"), rules);
    const result = git(
      tempRoot,
      ["check-ignore", "--no-index", "--verbose", "--stdin", "-z"],
      {
        allowExitOne: true,
        input: paths.map((filePath) => `${filePath}\0`).join(""),
        env: {
          ...process.env,
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
        },
      }
    );
    const entries = result.stdout.split("\0");
    const covered = new Set();
    for (let index = 3; index < entries.length; index += 4) {
      if (entries[index]) covered.add(entries[index]);
    }
    return covered;
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

export async function findUncoveredSecretFiles(root = repoRoot) {
  const [gitignore, easignore] = await Promise.all([
    readFile(path.join(root, ".gitignore"), "utf8"),
    readFile(path.join(root, ".easignore"), "utf8"),
  ]);

  const ignoredFiles = git(root, [
    "ls-files",
    "--others",
    "--ignored",
    "--exclude-standard",
    "-z",
  ])
    .stdout.split("\0")
    .filter((filePath) => filePath && isSecretLikeFile(filePath));

  const ignoredCandidates = await matchingIgnoreRules(
    SECRET_FILE_CANDIDATES.filter((filePath) => isSecretLikeFile(filePath)),
    gitignore
  );
  const secretFiles = [...new Set([...ignoredFiles, ...ignoredCandidates])];

  if (secretFiles.length === 0) return [];
  const covered = await matchingIgnoreRules(secretFiles, easignore);
  return secretFiles.filter((filePath) => !covered.has(filePath)).sort();
}

export function formatUncoveredSecretFiles(paths) {
  return [
    "Gitignored secret-like files missing from .easignore (filenames only):",
    ...paths.map((filePath) => `- ${filePath}`),
  ].join("\n");
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const uncovered = await findUncoveredSecretFiles();
    if (uncovered.length > 0) {
      console.error(formatUncoveredSecretFiles(uncovered));
      process.exitCode = 1;
    } else {
      console.log(
        "All gitignored secret-like files are covered by .easignore."
      );
    }
  } catch (error) {
    console.error(
      `Unable to check .easignore secret coverage: ${
        error instanceof Error ? error.message : "unknown error"
      }`
    );
    process.exitCode = 1;
  }
}
