import type { PoolClient } from "pg";
import { getDbPool, withSchemaDdlLock } from "@/utils/db/db-service";

export const FEEDBACK_TYPES = ["bug", "feature_request", "gave_up"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

export type AgentFeedbackInput = {
  type: FeedbackType;
  attempted: string;
  happened: string;
  whyNeeded?: string;
  howUsed?: string;
  toolName?: string;
  error?: string;
  apiKeyId?: number | null;
};

export type AgentFeedbackRow = {
  id: number;
  report_type: FeedbackType;
  attempted: string;
  happened: string;
  why_needed: string | null;
  how_used: string | null;
  tool_name: string | null;
  error_text: string | null;
  api_key_id: number | null;
  created_at: string;
};

const REDACTED = "[REDACTED]";
const MAX_FIELD = 4000;

let tableReady = false;

export function stripSensitiveText(input: string): string {
  return input
    .replace(/\bnsec1[a-z0-9]{20,}\b/gi, REDACTED)
    .replace(/\b(?:ss_|mm_)[a-f0-9]{16,}\b/gi, REDACTED)
    .replace(/\bBearer\s+[A-Za-z0-9._\-+=/]{8,}/gi, `Bearer ${REDACTED}`)
    .replace(
      /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9._-]+\.[A-Za-z0-9._-]+\b/g,
      REDACTED
    )
    .replace(
      /(?:nsec|private[_-]?key|secret(?:[_-]?key)?)\s*[:=]\s*(?:0x)?[a-f0-9]{64}\b/gi,
      REDACTED
    )
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, REDACTED)
    .replace(
      /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/g,
      REDACTED
    );
}

function cleanField(
  value: string | undefined,
  required: boolean
): string | null {
  if (value === undefined) return required ? "" : null;
  const trimmed = stripSensitiveText(value).trim().slice(0, MAX_FIELD);
  if (!trimmed) return required ? "" : null;
  return trimmed;
}

export async function ensureAgentFeedbackTable(): Promise<void> {
  if (tableReady) return;
  const pool = getDbPool();
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await withSchemaDdlLock(client, async (locked) => {
      await locked.query(`
        CREATE TABLE IF NOT EXISTS mcp_agent_feedback (
          id SERIAL PRIMARY KEY,
          report_type TEXT NOT NULL CHECK (report_type IN ('bug', 'feature_request', 'gave_up')),
          attempted TEXT NOT NULL,
          happened TEXT NOT NULL,
          why_needed TEXT,
          how_used TEXT,
          tool_name TEXT,
          error_text TEXT,
          api_key_id INTEGER,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_agent_feedback_created_at
          ON mcp_agent_feedback(created_at);
        CREATE INDEX IF NOT EXISTS idx_mcp_agent_feedback_type
          ON mcp_agent_feedback(report_type);
      `);
    });
    tableReady = true;
  } finally {
    client?.release();
  }
}

export async function insertAgentFeedback(
  input: AgentFeedbackInput
): Promise<{ id: number }> {
  await ensureAgentFeedbackTable();
  const attempted = cleanField(input.attempted, true);
  const happened = cleanField(input.happened, true);
  if (!attempted || !happened) {
    throw new Error("attempted and happened are required");
  }
  const pool = getDbPool();
  const result = await pool.query<{ id: number }>(
    `INSERT INTO mcp_agent_feedback
      (report_type, attempted, happened, why_needed, how_used, tool_name, error_text, api_key_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      input.type,
      attempted,
      happened,
      cleanField(input.whyNeeded, false),
      cleanField(input.howUsed, false),
      cleanField(input.toolName, false),
      cleanField(input.error, false),
      input.apiKeyId ?? null,
    ]
  );
  return { id: result.rows[0]!.id };
}

export async function listAgentFeedback(
  limit = 100
): Promise<AgentFeedbackRow[]> {
  await ensureAgentFeedbackTable();
  const pool = getDbPool();
  const capped = Math.min(Math.max(limit, 1), 500);
  const result = await pool.query<AgentFeedbackRow>(
    `SELECT id, report_type, attempted, happened, why_needed, how_used,
            tool_name, error_text, api_key_id, created_at
       FROM mcp_agent_feedback
      ORDER BY created_at DESC, id DESC
      LIMIT $1`,
    [capped]
  );
  return result.rows;
}

export type FeedbackDigest = {
  since: string;
  total: number;
  byType: Array<{ type: string; count: number }>;
  byTool: Array<{ tool: string; count: number }>;
  byTypeAndTool: Array<{ type: string; tool: string; count: number }>;
};

export async function digestAgentFeedback(
  sinceDays = 7
): Promise<FeedbackDigest> {
  await ensureAgentFeedbackTable();
  const pool = getDbPool();
  const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);
  const params = [since.toISOString()];
  const [total, byType, byTool, byTypeAndTool] = await Promise.all([
    pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM mcp_agent_feedback WHERE created_at >= $1`,
      params
    ),
    pool.query<{ type: string; count: string }>(
      `SELECT report_type AS type, COUNT(*)::text AS count
         FROM mcp_agent_feedback
        WHERE created_at >= $1
        GROUP BY report_type
        ORDER BY COUNT(*) DESC, report_type`,
      params
    ),
    pool.query<{ tool: string; count: string }>(
      `SELECT COALESCE(tool_name, '(none)') AS tool, COUNT(*)::text AS count
         FROM mcp_agent_feedback
        WHERE created_at >= $1
        GROUP BY COALESCE(tool_name, '(none)')
        ORDER BY COUNT(*) DESC, tool`,
      params
    ),
    pool.query<{ type: string; tool: string; count: string }>(
      `SELECT report_type AS type, COALESCE(tool_name, '(none)') AS tool,
              COUNT(*)::text AS count
         FROM mcp_agent_feedback
        WHERE created_at >= $1
        GROUP BY report_type, COALESCE(tool_name, '(none)')
        ORDER BY COUNT(*) DESC, type, tool`,
      params
    ),
  ]);
  return {
    since: since.toISOString(),
    total: Number(total.rows[0]?.count ?? 0),
    byType: byType.rows.map((row) => ({
      type: row.type,
      count: Number(row.count),
    })),
    byTool: byTool.rows.map((row) => ({
      tool: row.tool,
      count: Number(row.count),
    })),
    byTypeAndTool: byTypeAndTool.rows.map((row) => ({
      type: row.type,
      tool: row.tool,
      count: Number(row.count),
    })),
  };
}

export function formatFeedbackDigest(digest: FeedbackDigest): string {
  const lines = [
    `Self-sown agent feedback since ${digest.since}`,
    `Total: ${digest.total}`,
    "",
    "By type:",
    ...(digest.byType.length
      ? digest.byType.map((row) => `  ${row.type}: ${row.count}`)
      : ["  (none)"]),
    "",
    "By tool:",
    ...(digest.byTool.length
      ? digest.byTool.map((row) => `  ${row.tool}: ${row.count}`)
      : ["  (none)"]),
    "",
    "By type and tool:",
    ...(digest.byTypeAndTool.length
      ? digest.byTypeAndTool.map(
          (row) => `  ${row.type} / ${row.tool}: ${row.count}`
        )
      : ["  (none)"]),
  ];
  return lines.join("\n");
}
