---
name: Replit AI blueprints scaffold Express/Drizzle that breaks this repo
description: Why the standard Replit AI-integration blueprints don't drop cleanly into this Next.js pages-router app, and how the xAI Grok seam is wired instead.
---

# Replit AI-integration blueprints scaffold Express/Drizzle boilerplate — breaks the build here

This app is **Next.js pages-router + pnpm + raw `pg`** (no Express, no Drizzle).
The Replit AI-integration blueprints scaffold server files under
`replit_integrations/`, `server/replit_integrations/`, `shared/models/` and a
staging dir `.replit_integration_files/` that import `express`, `drizzle-orm`,
`drizzle-zod` (+ batch helpers `p-limit`/`p-retry`) and expect
`registerChatRoutes(app)` + `npm run db:push`.

**Why that breaks us:** root `tsconfig.json` has a broad
`include: ["**/*.ts","**/*.tsx"]` with only a small exclude list, so ANY new
`.ts` the blueprint drops is compiled by `tsc --noEmit` and `next build`. With no
express/drizzle installed, that's an instant build break.

**How the LLM is wired here instead:**

- Shared client: `utils/assistant/llm.ts` (`getXaiClient`) talks to xAI at
  `https://api.x.ai/v1` with `XAI_API_KEY` through the official `openai` SDK.
- Model ids live in `utils/assistant/models.ts`.
- Storefront JSON: `utils/storefront/llm-json.ts` (`callLLMJson`) returns null
  with no creds so features degrade to the deterministic draft.
- Do not reintroduce Replit AI Integrations Anthropic env vars or
  `@anthropic-ai/sdk`.
