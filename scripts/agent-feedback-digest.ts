/**
 * Weekly digest of MCP agent feedback, grouped by type and tool.
 *
 *   DATABASE_URL=... pnpm exec tsx scripts/agent-feedback-digest.ts
 *   DATABASE_URL=... pnpm exec tsx scripts/agent-feedback-digest.ts --days 7
 *
 * Prints to stdout. Does not send email or post anywhere.
 */
import {
  digestAgentFeedback,
  formatFeedbackDigest,
} from "../utils/mcp/agent-feedback";

function daysFromArgv(argv: string[]): number {
  const idx = argv.indexOf("--days");
  if (idx === -1) return 7;
  const value = Number(argv[idx + 1]);
  return Number.isFinite(value) && value > 0 ? value : 7;
}

const digest = await digestAgentFeedback(daysFromArgv(process.argv));
process.stdout.write(`${formatFeedbackDigest(digest)}\n`);
