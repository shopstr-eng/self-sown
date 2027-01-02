/** @type {import('next').NextConfig} */

import withPWAInit from "@ducanh2912/next-pwa";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const withPWA = withPWAInit({
  dest: "public",
  register: true,
  skipWaiting: true,
  clientsClaim: true,
  cleanupOutdatedCaches: true,
  reloadOnOnline: true,
  disable: process.env.NODE_ENV === "development",
  runtimeCaching: [
    // Page navigations (HTML) — NEVER cache. A stale HTML doc on a
    // seller's custom domain is what bricked the storefront for 7 days.
    {
      urlPattern: ({ request }) => request.mode === "navigate",
      handler: "NetworkOnly",
    },
    // Storefront slug/domain lookup — NEVER cache. A stale negative
    // (404 before the seller's domain was verified, or before a slug
    // was registered) would otherwise stick around for 24h and make
    // the custom domain look permanently misconfigured.
    {
      urlPattern: ({ url }) => url.pathname.startsWith("/api/storefront/"),
      handler: "NetworkOnly",
    },
    // Other APIs — short NetworkFirst, do NOT keep for a day.
    {
      urlPattern: ({ url }) =>
        url.pathname.startsWith("/api/") &&
        !url.pathname.startsWith("/api/storefront/"),
      handler: "NetworkFirst",
      options: {
        cacheName: "api-cache",
        networkTimeoutSeconds: 5,
        expiration: {
          maxEntries: 50,
          maxAgeSeconds: 5 * 60,
        },
      },
    },
    // Static assets by extension — CacheFirst is fine.
    {
      urlPattern:
        /\.(?:png|jpg|jpeg|svg|gif|ico|webp|avif|css|js|mjs|woff2?|ttf)$/i,
      handler: "CacheFirst",
      options: {
        cacheName: "static-assets",
        expiration: {
          maxEntries: 200,
          maxAgeSeconds: 7 * 24 * 60 * 60,
        },
      },
    },
  ],
  sw: {
    swSrc: "./public/service-worker.js",
    swDest: "service-worker.js",
  },
});

const isDevBuild = process.env.SS_DEV_BUILD === "1";

const nextConfig = {
  allowedDevOrigins: [
    "e9ba601a-36d6-4d29-ba29-e886d75befcb-00-o2i19us8bom3.picard.replit.dev",
  ],
  bundlePagesRouterDependencies: true,
  output: "standalone",
  // Required so Next.js's file tracer walks up to the pnpm workspace root
  // and bundles the workspace packages + their deps into .next/standalone.
  outputFileTracingRoot: path.join(__dirname, "."),
  reactStrictMode: true,
  allowedDevOrigins: [
    process.env.REPLIT_DEV_DOMAIN,
    process.env.VERCEL_URL,
  ].filter(Boolean),
  poweredByHeader: false,
  typescript: {
    ignoreBuildErrors: true,
  },
  transpilePackages: [
    "@self-sown/domain",
    "@self-sown/nostr",
    "@self-sown/api-client",
  ],
  turbopack: {
    root: process.cwd(),
  },
  // Memory-bounded build settings for the dev-workflow preview build only
  // (SS_DEV_BUILD is set by scripts/dev-server.sh). Cold Turbopack production
  // builds in this ~8GiB container kept getting SIGKILLed (exit 137):
  //  - The build FS cache (default-on in 16.3.x) buffers cache serialization
  //    in memory during the build — measured as the difference between a
  //    passing cold build (~7.0GB) and a SIGKILL (~7.1GB). Warm rebuilds here
  //    weren't faster anyway (every restart rebuilds fully), so no upside.
  //  - Turbopack runs PostCSS/Babel loaders in a pool of child PROCESSES
  //    (the "postcss worker" that dies mid-IPC); workerThreads runs the same
  //    work in-process, using less memory and CPU.
  //  - Static-generation workers default to nproc-1 child processes; cpus: 2
  //    and workerThreads cap and share that memory instead.
  //  - Production source maps cost hundreds of MB to emit and are useless in
  //    the dev preview.
  // Deploy builds (scripts/deploy-build.sh) do NOT set SS_DEV_BUILD and are
  // unchanged.
  ...(isDevBuild
    ? {
        experimental: {
          turbopackFileSystemCacheForBuild: false,
          turbopackPluginRuntimeStrategy: "workerThreads",
          turbopackSourceMaps: false,
          cpus: 2,
          workerThreads: true,
        },
      }
    : {}),
  async redirects() {
    return [
      {
        source: "/map",
        destination: "/farms",
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/stall/:slug/listing/:productSlug",
          destination: "/listing/:productSlug?_sf=:slug",
        },
        {
          source: "/stall/:slug/cart",
          destination: "/cart?_sf=:slug",
        },
      ],
      afterFiles: [
        {
          source: "/sitemap.xml",
          destination: "/api/sitemap.xml",
        },
        {
          source: "/rss.xml",
          destination: "/api/rss.xml",
        },
        {
          source: "/feeds/products.xml",
          destination: "/api/feeds/products.xml",
        },
        {
          source: "/feeds/products.csv",
          destination: "/api/feeds/products.csv",
        },
        {
          source: "/feed.xml",
          destination: "/api/rss.xml",
        },
        {
          source: "/openapi.json",
          destination: "/api/openapi.json",
        },
        {
          source: "/docs",
          destination: "/developers",
        },
        {
          source: "/register",
          destination: "/api/oauth2/register",
        },
        {
          source: "/.well-known/agent.json",
          destination: "/api/.well-known/agent.json",
        },
        {
          source: "/.well-known/http-message-signatures-directory",
          destination: "/api/.well-known/http-message-signatures-directory",
        },
        {
          source: "/.well-known/muse-challenge/:token",
          destination: "/api/.well-known/muse-challenge?token=:token",
        },
      ],
      fallback: [],
    };
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "www.google.com" },
      { protocol: "https", hostname: "www.facebook.com" },
      { protocol: "https", hostname: "www.twitter.com" },
      { protocol: "https", hostname: "www.instagram.com" },
      { protocol: "https", hostname: "duckduckgo.com" },
      { protocol: "https", hostname: "www.youtube.com" },
      { protocol: "https", hostname: "www.pinterest.com" },
      { protocol: "https", hostname: "www.linkedin.com" },
      { protocol: "https", hostname: "www.reddit.com" },
      { protocol: "https", hostname: "www.quora.com" },
      { protocol: "https", hostname: "www.wikipedia.org" },
    ],
  },
};

export default withPWA(nextConfig);
