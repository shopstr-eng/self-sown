---
name: Regulation answer safety contract
description: The food-regulation chat's fail-closed rules — engine decides, LLM only explains, citations and decision wording are deterministic.
---

The wedge regulation chat exists to never hallucinate food law. Its durable safety rules:

- The compliance decision comes only from the deterministic engine over schema-validated corpus rows; the decision sentence served to users is composed in code, never by the model. The model may only write a supplementary body, validated for citation membership (engine-evaluated rules only — retrieved context is background, never citable) and decision contradictions, with a deterministic template as the floor.
- Ambiguity fails closed: multiple mentioned states, generic product words ("cheese" ≠ raw milk), and bare "online/ship" (intra- vs interstate unknown) all resolve to clarification, never a guessed slot. The engine never extrapolates a decision to an uncovered channel.
- Optional pgvector setup must never run inside the shared schema-DDL transaction: a failed CREATE EXTENSION aborts it and the COMMIT becomes a silent rollback while bootstrap reports success. Run it post-commit on a fresh connection; keep the full-text column in the shared schema string so both install paths get it.

**Why:** a wrong food-law answer gets sellers fined; fail-closed is the wedge's core promise (docs/producer-platform-plan.md).

**How to apply:** any change to the corpus schema, engine, parser, or explain seam must preserve these properties and their regression tests. Resolved 2026-11-30: no-channel answers are scoped to the evaluated channels, multi-channel questions clarify, and every number in a model body must appear in the evaluated rules.

- Contradiction phrase checks must target the sale, not the bare word: statutes say agencies are "prohibited from regulating" sellers, and a bare-word match made the live eval flaky on TX cottage food.
- Agency sources move without notice (PDA replaced its packet and dropped a sentence a row quoted). Run `pnpm run regulations:check-sources` (manual, never CI) before each review round; re-encode a row whose excerpt disappeared only from the current source text and flag it for the reviewer. Justia/leginfo/WI legislature/CDPH block automated fetches; the webFetch callback can read the WI and CDPH pages.
- Do not assume the deployed database still matches historical Neon notes. Classify connection variables and inspect production through the supported read-only query path before choosing a target; the old Neon secret is not evidence of a current production connection.
