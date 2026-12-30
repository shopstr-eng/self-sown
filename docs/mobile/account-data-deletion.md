# Account and selected-data deletion

The hosted web entry point is `/delete-account`. It is also linked from the
privacy policy, home-page footer and account settings. Mobile settings expose the
same account/data choices. A user can use the web entry point without an installed
app; execution requires signing in through the existing authentication/recovery
flow. A public key or email address alone is never sufficient.

## What is removed

The user previews and signs one immutable request:

| Category    | Automatic hosted deletion                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Content     | Owned cached profiles/storefronts, listings, blog posts, comments, reviews/reports, communities; scheduled blog posts; inventory and inventory history                    |
| Messages    | Owned or recipient-addressed cached gift wraps and own seller order-conversation state; unnecessary buyer PII in completed/canceled MCP orders and canceled subscriptions |
| Contacts    | Own notification email, captured audience, email flows; own recipient enrollments and their execution/engagement records                                                  |
| Analytics   | Own flow clicks/opens/conversions, affiliate click analytics, seller/buyer cart reports                                                                                   |
| Preferences | Relay/media configuration events, shop slug/domain/sender settings, local processor/shipping OAuth credentials, shipping defaults/parcel templates, discounts             |

Account mode includes every supported category, removes email/OAuth and recovery
credentials and pending OAuth handoffs, disables MCP keys and removes their stored
signing secret, revokes assistant sessions, removes push devices/challenges/activity
and marketplace authorization, and hides membership metadata. Data-only mode keeps
authentication intact. It can select every supported category without closing the
account.

Active recurring subscriptions, unresolved paid orders and locked escrow block
account closure. Resolve them first; external accounts are not deleted and no
external funds are spent or discarded. Data-only requests do not remove necessary
payment/fulfillment state.

## Retention and limits

Wallet events, bearer proofs, pending payment/escrow recovery material, financial
and fulfillment ledgers, dispute/idempotency records and opt-out suppressions are
not blindly erased. The preview/receipt explains these exceptions and directs
owners to **support@self-sown.com**, with their request ID, for a retention/fund
review. There is no invented legal deadline or promise to delete third-party
backups. Unlinked email-only records require separate ownership verification.

Other authors' messages cannot be deleted from relays with the recipient's key.
Media held by third-party servers, payment processors and independent relays may
retain copies. Requests covering more than 20,000 cached events require assisted
processing rather than silently dropping events from the request. Oversized
addresses/reference batches or more than 100 known relays also require assisted
processing; these are shown as blockers before any deletion.

Minimal owner public key, kind/cutoff and exact event-ID suppressions prevent old
events—including future-dated gift wraps already cached—from being cached again.
The receipt keeps scope, counts, relay URLs/results and signed public deletion
references, never a copy of deleted message contents or arbitrary tags. These
suppression/audit records remain to enforce deletion and support retries. Explicit
new publication with a later timestamp can recreate content; deleting an account
does not destroy the user's Nostr identity.

## Security and execution

Every operation requires NIP-98 authentication with the entire request payload
hashed into the proof. The verified signer determines ownership; caller identity
fields do not. Prepare snapshots the scope and event references; execute checks
confirmation, preview age, fresh financial blockers and actual-user signatures on
the exact expected kind-5 events. Replacement/addressable events include `a` as well
as `e`/`k` references. Remote signers use their actual identity, never their transport
key.

The local deletion and suppression writes are one PostgreSQL transaction with a
per-owner advisory lock shared by cache ingestion and cache-write triggers.
Suppression is checked before single/batch replacement deletes; product ingestion
and stock/history initialization share one transaction. A standalone initializer
takes the same lock and verifies the product still exists and is not suppressed.
Failed transactions roll
back. Replayed execution returns the same receipt without deleting newly published
content. Request IDs are owner-bound and cannot be widened.

The client publishes signed events to session write/read relays plus the latest
cached NIP-65 relay list and defaults. It records accepted/rejected/timeout counts
and separately records unattempted batches as pending. Foreground publication has
a 30-second time budget and four relay connections; retry skips previously
acknowledged event IDs, so repeated attempts make progress rather than restarting
completed work. It records acknowledgements,
not an assertion of remote erasure. Local deletion can succeed while relays fail;
status and relay retry remain available to the same Nostr signer after hosted
credentials are removed. The user can save a receipt and public signed events
before separately clearing their device session. Mobile cleanup removes only
selected identity-scoped cached queries, profile fallback, saved contacts and
preferences; preference cleanup also removes the NWC credential and resets relay
lists without spending funds. Account sign-out includes this scoped cleanup.
Unscoped legacy browser storage cannot be safely assigned to an account and is
not swept automatically; the confirmation discloses this limitation.

## Verification

`__tests__/privacy/deletion-db.test.ts` uses a separately supplied
`PRIVACY_TEST_DATABASE_URL` and real runtime schema bootstrap. Run only against an
isolated test database. It covers ownership, partial scope, credentials and funds,
recache suppression, address references, future-dated recipient messages,
transaction rollback, replay, blockers and relay status. Authentication and client
tests cover whole-payload binding, signing failures and relay retries.
The database suite also drives actual single/batch cache ingestion to verify fresh
profile/configuration/community/review replacements survive stale suppressed
events, and deleted inventory/history cannot be recreated during concurrent
ingestion or standalone stock initialization.

No tests should execute deletion against a real account or a production database.
Native binary/device verification and store disclosure updates are separate release
steps; source changes alone do not update existing store builds.
