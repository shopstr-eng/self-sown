---
name: Public calendar vs private reservations
description: NIP-52 recurrence and guest consent boundaries for every calendar client
---

Treat intent to attend publicly and a private reservation as separate decisions. Require explicit consent to publish an RSVP. Never turn a private booking into an RSVP, even for a signed-in buyer.

**Why:** NIP-52 does not define slot capacity or recurrence. A public relay cannot enforce private scheduling or retract copies of contact details. Sellers should not need an always-online signing key just to keep accepting guests.

**How to apply:** Maintain stable occurrence addresses across one-date edits. Compute upcoming slots independently of relay availability, and keep the seller's publishing step explicit. Changes to booking or reminder channels must never add private data to relay templates, analytics, or logged URLs.

Expo DOM confirmation controls must be in the rendered page, not native browser dialogs. Use `crypto.getRandomValues` when `randomUUID` is absent.

**Why:** Expo's bundled local views can silently return false from `window.confirm` on iOS and Android, and local DOM bundles do not always get secure-context APIs. A successful export doesn't exercise either behavior.

**How to apply:** Test shared mobile/web destructive actions and public opt-ins with a second explicit tap and no `randomUUID` available.
