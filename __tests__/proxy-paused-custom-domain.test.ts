/** @jest-environment node */

// Custom domains are paid. Without a plan, the seller's domain sends visitors
// to their /stall/<slug> address, marked so it can never bounce back.

import { NextRequest } from "next/server";
import type { HostResolution } from "@/utils/storefront/host-cache";

const lookupByHost = jest.fn(
  async (): Promise<HostResolution> => ({
    slug: "green-valley",
    pubkey: "ab".repeat(32),
    tlsActive: true,
    paused: true,
  })
);

jest.mock("@/utils/storefront/host-cache", () => ({
  lookupByHost: () => lookupByHost(),
}));

process.env.NEXT_PUBLIC_BASE_URL = "https://self-sown.com";
const { proxy } = require("@/proxy") as typeof import("@/proxy");

async function locationFor(path: string) {
  const res = await proxy(
    new NextRequest(`https://farm.example${path}`, {
      headers: { host: "farm.example" },
    })
  );
  expect(res.status).toBe(307);
  return res.headers.get("location");
}

test.each([
  ["/", "https://self-sown.com/stall/green-valley?via=domain"],
  [
    "/community?x=1",
    "https://self-sown.com/stall/green-valley/community?x=1&via=domain",
  ],
  [
    "/listing/Fresh-Eggs",
    "https://self-sown.com/listing/Fresh-Eggs?via=domain",
  ],
  ["/llms.txt", "https://self-sown.com/llms.txt?via=domain"],
])("redirects %s to the platform", async (path, expected) => {
  expect(await locationFor(path)).toBe(expected);
});
