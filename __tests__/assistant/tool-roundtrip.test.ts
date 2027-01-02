/** @jest-environment node */
import { runBuyerAssistant } from "@/utils/assistant/agent";
import { getLlmClient } from "@/utils/assistant/llm";

jest.mock("@/utils/assistant/llm", () => ({
  getLlmClient: jest.fn(),
  llmModel: () => "test-model",
}));

const create = jest.fn();

beforeEach(() => {
  jest.mocked(getLlmClient).mockResolvedValue({
    chat: { completions: { create } },
  } as never);
  create.mockReset();
});

test("returns tool results to the model and serves the final reply", async () => {
  create
    .mockResolvedValueOnce({
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            content: "",
            tool_calls: [
              {
                id: "call_eggs",
                type: "function",
                function: {
                  name: "get_categories",
                  arguments: "{}",
                },
              },
            ],
          },
        },
      ],
    })
    .mockResolvedValueOnce({
      choices: [
        {
          finish_reason: "stop",
          message: { content: "Eggs are listed." },
        },
      ],
    });

  const callTool = jest.fn(async (name: string) => ({
    text: JSON.stringify({ tool: name, categories: ["eggs"] }),
    isError: false,
  }));

  const result = await runBuyerAssistant({
    shopName: null,
    stallPubkey: null,
    messages: [{ role: "user", content: "What categories are there?" }],
    mcp: {
      listTools: async () => [
        {
          name: "get_categories",
          description: "List categories",
          inputSchema: { type: "object", properties: {} },
        },
      ],
      callTool,
    },
  });

  expect(callTool).toHaveBeenCalledWith("get_categories", {});
  expect(create).toHaveBeenCalledTimes(2);
  const followUp = create.mock.calls[1][0];
  expect(followUp.tools[0].function.name).toBe("get_categories");
  expect(followUp.messages.at(-1)).toEqual({
    role: "tool",
    tool_call_id: "call_eggs",
    content: JSON.stringify({ tool: "get_categories", categories: ["eggs"] }),
  });
  expect(result.reply).toBe("Eggs are listed.");
});

test("fails with a clear error when the LLM key is missing", async () => {
  jest.mocked(getLlmClient).mockResolvedValue(null);
  await expect(
    runBuyerAssistant({
      shopName: null,
      stallPubkey: null,
      messages: [{ role: "user", content: "hello" }],
      mcp: {
        listTools: async () => [],
        callTool: async () => ({ text: "", isError: false }),
      },
    })
  ).rejects.toThrow("LLM_API_KEY or OPENROUTER_API_KEY is not set");
});
