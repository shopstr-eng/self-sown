# Public content safety

Self-sown assesses supported public event payloads (listings, market/shop
profiles, blog/community posts, communities and reviews) and public image/PDF
uploads using the existing server-side OpenAI-compatible model integration (OpenRouter at launch). Public text and
media are sent to that provider for assessment. Provider failure, ambiguous or
malformed decisions, inaccessible media, unsupported embeds, oversized input
and capacity exhaustion withhold content; they never constitute approval.
Private/encrypted messages, payment events, reports, and relay settings are not
sent to the classifier. These safeguards are not a claim to enforce every
conduct rule in private communications.
Encrypted agreement attachments and private chat/order PDFs explicitly use the
private upload path; ciphertext must not be submitted as if it were a public PDF.

## Enforcement

- Web publication checks before signing/saving/broadcasting, and again at the
  relay-manager boundary. Mobile listing publication caches/assesses before
  broadcasting (like mobile profile, blog and community publication).
- Server cache ingestion rejects prohibited public events before any mutation,
  including replacement deletes. Shared server relay publishing also checks.
- Server public event reads assess legacy rows too, including SSR/agent reads.
  Browser relay subscriptions withhold events until assessment completes.
  A shortened or entirely withheld page must not terminate raw database
  pagination. Product-page reads keep the raw SQL continuation separately;
  the products API returns it in `X-Next-Offset` while preserving the existing
  array body. Both browser catalogue loaders follow that continuation instead
  of inferring exhaustion from the moderated array length.
- Web Blossom and mobile listing-media uploads assess the actual bytes before
  sending to third-party storage. JPEG, PNG and static WebP up to 5 MB are
  supported; PDFs up to 5 MB / 20 pages are supported on web. Animated images,
  audio/video and third-party social embeds are withheld, not text-only approved.
- All server-side media fetching uses the existing DNS-pinned SSRF guard with
  byte/pixel/count/time limits. Decisions are keyed by the entire payload or
  actual uploaded bytes, never by an untrusted claimed event ID.

## Limits and operations

Automated checks can produce false positives and false negatives. They are a
safeguard, not a guarantee of legality; local food and ordinary artisan
commerce are explicitly permitted by the classifier instructions. Tests mock
classifier decisions to verify enforcement, not classifier accuracy.

Remote media assessment is point-in-time. Independent hosts can subsequently
change a URL's response; Self-sown does not own or delete those copies. Event
approvals expire after one minute, and failures are not treated as approval.
An outage may therefore temporarily hide otherwise lawful content and prevent
publication. Private content is unaffected. No emergency fail-open switch is
provided. The check endpoints have per-IP/global request budgets and the
classifier has a bounded concurrency/cache footprint. Large cold catalogues
can take longer to assess; content must not be displayed to mask a timeout.

These controls apply only to Self-sown-operated paths. Independent clients can
publish directly to independent Nostr relays, which may retain or redistribute
events even when Self-sown refuses them. No relay deletion or network-wide
moderation is claimed. A future change to model/policy must invalidate approval
caches rather than reusing decisions made under an older policy.
