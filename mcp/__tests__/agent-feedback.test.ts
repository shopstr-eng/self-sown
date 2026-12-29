import {
  formatFeedbackDigest,
  stripSensitiveText,
} from "@/utils/mcp/agent-feedback";

describe("stripSensitiveText", () => {
  it("redacts API keys, nsecs, bearer tokens, emails, and phone numbers", () => {
    const raw = [
      "key ss_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "legacy mm_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "nsec1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
      "Authorization Bearer tok_live_secret_value",
      "write to farmer@example.com or call 415-555-0100",
      "private_key: " + "ab".repeat(32),
    ].join("\n");
    const cleaned = stripSensitiveText(raw);
    expect(cleaned).not.toMatch(/ss_a{8}/);
    expect(cleaned).not.toMatch(/mm_b{8}/);
    expect(cleaned).not.toMatch(/nsec1q/);
    expect(cleaned).not.toMatch(/tok_live_secret_value/);
    expect(cleaned).not.toMatch(/farmer@example.com/);
    expect(cleaned).not.toMatch(/415-555-0100/);
    expect(cleaned).not.toMatch(/ab{8}/);
    expect(cleaned).toContain("[REDACTED]");
  });

  it("leaves ordinary tool names and product ids alone", () => {
    const text = "search_products failed for product " + "cd".repeat(32);
    expect(stripSensitiveText(text)).toBe(text);
  });
});

describe("formatFeedbackDigest", () => {
  it("groups counts by type and tool", () => {
    const text = formatFeedbackDigest({
      since: "2026-12-22T00:00:00.000Z",
      total: 3,
      byType: [
        { type: "bug", count: 2 },
        { type: "gave_up", count: 1 },
      ],
      byTool: [
        { tool: "create_order", count: 2 },
        { tool: "(none)", count: 1 },
      ],
      byTypeAndTool: [
        { type: "bug", tool: "create_order", count: 2 },
        { type: "gave_up", tool: "(none)", count: 1 },
      ],
    });
    expect(text).toContain("Total: 3");
    expect(text).toContain("bug: 2");
    expect(text).toContain("create_order: 2");
    expect(text).toContain("gave_up / (none): 1");
  });
});
