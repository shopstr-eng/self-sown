---
name: Agent Markdown copies are indexable
description: Why the AI-crawler Markdown/JSON copies of pages must not carry noindex, and how duplicates are handled instead.
---

The Markdown/JSON copies of pages served to AI crawlers (GPTBot, ClaudeBot, PerplexityBot) must NOT send `X-Robots-Tag: noindex`. Point a `Link: <html url>; rel="canonical"` header at the HTML page instead.

**Why:** an SEO audit (Dec 2026) flagged that noindex told exactly the bots we want citing us to drop those pages.

**How to apply:** platform pages and stall pages emit the canonical. Custom-domain stall copies emit no canonical, because their host can arrive through the forgeable `?host=` fallback, and a canonical URL must never be chosen by the caller.
