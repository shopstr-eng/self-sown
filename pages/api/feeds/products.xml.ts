import type { NextApiRequest, NextApiResponse } from "next";
import { serveMerchantProductFeed } from "@/utils/feeds/load-merchant-product-feed";

export const config = { api: { responseLimit: false } };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method && req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).end();
  }
  return serveMerchantProductFeed(res, "xml");
}
