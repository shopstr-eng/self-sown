---
name: Replit AI blueprints scaffold Express/Drizzle that breaks this repo
description: Why the standard Replit AI-integration blueprints don't drop cleanly into this Next.js pages-router app, and how the OpenAI-compatible LLM seam is wired instead.
---

# Replit AI-integration blueprints scaffold Express/Drizzle boilerplate — breaks the build here

This app is **Next.js pages-router + pnpm + raw `pg`** (no Express, no Drizzle).
The Replit AI-integration blueprints scaffold server files that import
`express` and `drizzle-orm` and break `tsc` / `next build`.

**How the LLM is wired here instead:**

- Shared client: `utils/assistant/llm.ts` (`getLlmClient`) uses the official
  `openai` SDK against `LLM_BASE_URL` (default `https://openrouter.ai/api/v1`).
- Key: `LLM_API_KEY`, falling back to `OPENROUTER_API_KEY`.
- Model ids: `utils/assistant/models.ts`, default `x-ai/grok-4.7`, with
  optional `LLM_MODEL` and `LLM_MODEL_*` overrides.
- Storefront JSON: `utils/storefront/llm-json.ts` returns null with no creds.
- Do not reintroduce Replit AI Integrations proxy vars or provider-specific
  Anthropic/xAI clients.
