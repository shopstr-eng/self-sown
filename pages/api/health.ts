import type { NextApiRequest, NextApiResponse } from "next";
import { llmHealth } from "@/utils/assistant/llm";

export default function handler(_req: NextApiRequest, res: NextApiResponse) {
  const llm = llmHealth();
  res.status(200).json({
    status: "ok",
    timestamp: new Date().toISOString(),
    llm,
  });
}
