const nextJest = require("next/jest");

const createJestConfig = nextJest({
  // Provide the path to our Next.js app to load next.config.js and .env files in our test environment
  dir: "./",
});

const customJestConfig = {
  setupFilesAfterEnv: ["<rootDir>/jest.setup.js"],
  testEnvironment: "jest-environment-jsdom",
  // Jest's default testMatch also globs EVERY file under __tests__/, which
  // would try to run shared helpers (e.g. __tests__/utils/x402-mint-stub.ts)
  // as suites and fail them for having no tests. Match only real test files.
  testMatch: ["**/?(*.)+(spec|test).[jt]s?(x)"],
  // next/jest only adds `.next` to test/watch ignore lists, NOT to the haste-map
  // crawl (which is driven by modulePathIgnorePatterns). The dev workflow runs
  // `next build`, so jest would otherwise crawl `.next/standalone` and crash with
  // "Cannot parse .next/standalone/package.json" when the build rewrites those
  // files mid-crawl. Exclude the whole build dir from module resolution.
  //
  // `.next-last-good` (and its `.prev`/`.new` rotation siblings) is the dev
  // server's last-good snapshot (see scripts/dev-server.sh) — it is intentionally
  // kept and regenerated on every successful build, and its standalone bundle's
  // package.json shares our package name, so jest-haste-map must skip it or every
  // run warns about a naming collision.
  modulePathIgnorePatterns: [
    "<rootDir>/\\.next/",
    "<rootDir>/\\.next-last-good",
  ],
  collectCoverageFrom: [
    "utils/**/*.{ts,tsx}",
    "components/**/*.{ts,tsx}",
    "pages/**/*.{ts,tsx}",
    "!**/*.d.ts",
    "!**/node_modules/**",
    "!pages/_app.tsx",
    "!pages/_document.tsx",
    "!public/**",
  ],
  coverageThreshold: {
    global: {
      branches: 10,
      functions: 10,
      lines: 20,
      statements: 20,
    },
  },
  moduleNameMapper: {
    // Unify React across the monorepo: apps/mobile pins its own react copy,
    // and without this a component test gets two React instances (hooks
    // dispatcher null) when the renderer drives the render. Verified under
    // @testing-library/react-native v14 (backed by the maintained
    // `test-renderer` package, NOT the deprecated react-test-renderer).
    "^react(/.*)?$": "<rootDir>/node_modules/react$1",
    // Workspace packages are ESM TypeScript. Resolve them to source so Jest
    // transforms them even when pnpm places the package under node_modules.
    "^@self-sown/domain$": "<rootDir>/packages/domain/src/index.ts",
    "^@self-sown/nostr$": "<rootDir>/packages/nostr/src/index.ts",
    "^@self-sown/api-client$": "<rootDir>/packages/api-client/src/index.ts",
    // Handle module aliases
    "^@/(.*)$": "<rootDir>/$1",
  },
};

module.exports = async () => {
  const jestConfig = await createJestConfig(customJestConfig)();
  // ESM-only deps (nostr-tools, @noble/*, @scure/*, @cashu/cashu-ts, etc.) must
  // be transformed by Jest or Node crashes with "Cannot use import statement
  // outside a module".
  //
  // A single optional-group negative lookahead does NOT work here: because the
  // pattern isn't anchored, the regex engine backtracks and matches at the outer
  // `node_modules/.pnpm` (with the optional `.pnpm/.../node_modules/` group empty),
  // wrongly IGNORING ESM-only deps like @noble/curves/secp256k1.js so they reach
  // Node untransformed and crash. Use TWO explicit patterns instead — one for the
  // pnpm store layout and one for the classic/hoisted layout — each asserting the
  // package dir right before its files.
  const esmAllowlist =
    "dexie|nostr-tools|@noble|@scure|@getalby|@cashu|uuid|query-string|decode-uri-component|filter-obj|split-on-first|unpdf|parse5|entities";
  jestConfig.transformIgnorePatterns = [
    `node_modules/\\.pnpm/[^/]+/node_modules/(?!(${esmAllowlist})/)`,
    `node_modules/(?!\\.pnpm/)(?!(${esmAllowlist})/)`,
    "^.+\\.module\\.(css|sass|scss)$",
  ];

  return jestConfig;
};
