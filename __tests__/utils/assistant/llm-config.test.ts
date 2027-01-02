/** @jest-environment node */
import {
  DEFAULT_LLM_BASE_URL,
  isOpenRouterBaseUrl,
  llmHealth,
  resolveLlmConfig,
} from "@/utils/assistant/llm";
import { DEFAULT_LLM_MODEL, llmModel } from "@/utils/assistant/models";

const ORIGINAL = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe("LLM config resolution", () => {
  it("defaults the base URL to OpenRouter and prefers LLM_API_KEY", () => {
    const config = resolveLlmConfig({
      LLM_API_KEY: "llm-key",
      OPENROUTER_API_KEY: "or-key",
    });
    expect(config).toEqual({
      apiKey: "llm-key",
      baseURL: DEFAULT_LLM_BASE_URL,
      defaultHeaders: {
        "HTTP-Referer": "https://self-sown.com",
        "X-Title": "Self-sown",
      },
    });
  });

  it("falls back to OPENROUTER_API_KEY", () => {
    expect(resolveLlmConfig({ OPENROUTER_API_KEY: "or-key" })?.apiKey).toBe(
      "or-key"
    );
  });

  it("omits OpenRouter headers for any other base URL", () => {
    const config = resolveLlmConfig({
      LLM_API_KEY: "cashu-token",
      LLM_BASE_URL: "https://api.routstr.com/v1",
    });
    expect(config?.baseURL).toBe("https://api.routstr.com/v1");
    expect(config?.defaultHeaders).toBeUndefined();
    expect(isOpenRouterBaseUrl("https://api.routstr.com/v1")).toBe(false);
    expect(isOpenRouterBaseUrl("https://openrouter.ai/api/v1")).toBe(true);
  });

  it("reports a clear health error when the key is missing", () => {
    expect(llmHealth({})).toEqual({
      configured: false,
      baseURL: DEFAULT_LLM_BASE_URL,
      model: DEFAULT_LLM_MODEL,
      error: "LLM_API_KEY or OPENROUTER_API_KEY is not set",
    });
  });

  it("uses per-feature model overrides before LLM_MODEL", () => {
    process.env.LLM_MODEL = "shared-model";
    process.env.LLM_MODEL_ASSISTANT = "assistant-model";
    expect(llmModel("assistant")).toBe("assistant-model");
    expect(llmModel("moderation")).toBe("shared-model");
    delete process.env.LLM_MODEL;
    delete process.env.LLM_MODEL_ASSISTANT;
    expect(llmModel()).toBe(DEFAULT_LLM_MODEL);
  });
});
