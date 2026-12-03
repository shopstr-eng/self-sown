---
name: Commerce content policy scope
description: Owner-directed content exclusions for the commerce platform and store-rating declarations.
---

The owner requested that Self-sown prohibit sensitive content named in the Google Play questionnaire: sexual material, violence, offensive/hateful language, controlled substances, and age-restricted products or activities. These restrictions cover seller catalogs, not only comments and reviews.

**Why:** The platform's intended purpose is peer-to-peer commerce unrelated to adult or other sensitive content. The owner requested these exclusions, not merely a ban on already-illegal sales.

**How to apply:** Keep future policy and enforcement changes aligned with that scope. Do not interpret a sexual-content restriction as excluding sexual orientation or gender identity. A Terms prohibition alone is not evidence that the shipped app prevents the content or that a store declaration should automatically be “No.”

Use applicable Nostr NIPs for user-facing reporting, muting, and sensitive-content handling rather than designing a platform-only protocol.

**Why:** The owner explicitly requested Nostr interoperability for mobile safety controls. Blocking is client-side visibility control, not a promise that independent relays will reject or erase content.

**How to apply:** Keep public reports separate from private commerce conversations; do not attach private order contents or buyer contact information to a public report. Preserve existing mute-list entries and fail explicitly if the list cannot be read safely.
