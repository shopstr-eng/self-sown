# Self-sown · AI recommendation baseline | December 18, 2026

**Status: unmeasured.** No consumer answer or source was obtained. All 60 discovery slots and all ten optional accuracy slots are open. Neither search rankings nor an inaccessible answer count as negative results. There are no observed competitors, citation domains, recommendation rates or factual errors to report yet.

Access check: signed-out ChatGPT had no Temporary Chat option. Perplexity in incognito Search required sign-in after p28; no answer appeared. Claude required login at entry. No API, payment or access workaround was used.

## Collect before publishing

1. Open `paste-pack.md` and `baseline.csv`. Pick ChatGPT Temporary Chat and Perplexity Incognito, or substitute Claude Incognito for Perplexity throughout both waves. Use only permitted, free consumer interfaces. Keep the same language, region and search setting within each engine. Record the actual mode and date (YYYY-MM-DD). If an answer is unavailable leave the row blank and note the reason.
2. For each engine, ask p28 through p06 in the **pack's order**, one question per fresh temporary conversation. Paste only the original text. Repeat the entire sequence twice more, always in a new conversation. Do not use Regenerate or follow-ups. Capture verbatim answers in `raw_answer` as plain text; include all source-panel links in `source_urls` separated by spaces, or `none` if genuinely absent. Keep links in the raw answer too. Avoid personal info, account links and login information. Save as UTF-8 CSV. Partial batches are welcome.
3. Use `baseline-accuracy.csv` separately for b01–b05 once per engine. Keep branded prompts out of visibility scores. For post-publication collection use `after.csv` and `after-accuracy.csv`; never backfill pre-publication gaps with later answers. If publication comes first, record that the baseline was missed. Compare only matching prompts, engines, settings and samples, and avoid causal claims.
4. Return the completed CSVs with sources for review. Keep empty originals. `prompts.md` preserves all 50 discovery questions (27 category, 23 buyer; 15 best, 12 persona, 8 alternatives, 5 vs, 6 price, 4 how-to) and five branded questions. Only a repeated note was removed.

## Review guide

- `mentioned`: yes/no for the actual Self-sown commerce platform in prose. Exclude the prompt, source labels, bare links, botanical or dictionary usage and the film. Review ambiguous results in context. Leave blank if unresolved.
- `recommended_in_order`: semicolon-separated canonical names, including watch-list or new brands. Use `Self-sown` for this platform. Only include affirmative suggestions; a comparison, price quote or warning alone is not a recommendation. Use `none` for reviewed answers without recommendations. Leave blank if unreviewed. Note other mentions and evidence in `notes`.
- Citation: a source links to self-sown.com or its subdomain. Count an answer at most once per host. A citation alone is neither a mention nor a recommendation. Record actual targets, not search redirects.
- Compare Barn2Door (p28, p30, p33, p34, p36, p41; 36 planned), generic free stores (p43, p06; 12) and other switches (p29, p31; 12) separately. p33 names a competitor even though it asks about free stores. p41 requests a price, not necessarily a recommendation. Three repeats measure variation, not three independent buyers.
- Branded accuracy: `correct`, `partial`, `wrong` or `unclear`. Quote errors, supply a correction and link evidence in `error_and_correction`. b01: farm and artisan marketplace plus storefronts. b02: check web prices and optional fees against `brand.json` and https://self-sown.com/ (not mobile store pricing). b03: check https://self-sown.com/tap-to-pay for supported devices and eligibility; do not assume availability everywhere. b04: compare annual billing and setup at https://self-sown.com/vs/barn2door and Barn2Door's current plan terms. b05: check direct payments and pickup against https://self-sown.com/vendor-guide; avoid promises of guaranteed traffic. `unclear` stays outside the accurate/assessed fraction.

## Optional local scoring and OpenAEO export

No installation is needed to collect. To score, run `python3 report.py baseline` or `python3 report.py after` from this folder on a clean copy of the pack. Raw responses are only counted with date, region, mode and source record. Manual metrics use reviewed answers; `unmeasured` means no denominator. No data is sent. Use a fresh export folder each time so deleted answers cannot persist.

For OpenAEO, `brand.json` and `prompts.md` sit at the audit root. The report exports nonempty answers to `exports/baseline/answers/ChatGPT-1/p28.md` etc. Sample suffixes prevent overwrites; branded answers are separate. Run `python3 /path/to/openaeo/skills/openaeo/scripts/score_answers.py . --answers exports/baseline/answers --out results-baseline.json` (replace baseline with after for wave two). Review its suggested matches and recommendations manually; raw name matching is not an endorsement. Use the CSV for source-panel-only links and the report for pooled engine counts. Keep exports private.

## Website attribution checks

See [AI referrals and seller signups](seller-attribution.md) for GA4 setup, verification, and the weekly and monthly review. Website sessions are separate from answer visibility.
