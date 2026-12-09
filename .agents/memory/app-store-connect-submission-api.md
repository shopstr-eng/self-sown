# App Store Connect API — submission field gotchas

Driving an App Store submission through the ASC public API (ES256 key). Several fields are not where you would guess, and a few cannot be set by the public API at all.

## Auth / JWT

- ES256 signature MUST be ieee-p1363 encoded, not the default DER: `crypto.sign('sha256', data, { key: createPrivateKey(pem), dsaEncoding: 'ieee-p1363' })`. DER encoding returns 401 NOT_AUTHORIZED with no useful detail.

## TestFlight processing and tester availability

Read the build's `buildBetaDetail` relationship to distinguish
`IN_BETA_TESTING` internally from `READY_FOR_BETA_SUBMISSION` externally.
`builds/{id}/betaGroups` does not support GET; read a group's `builds`
collection instead, without a `sort` parameter.

**Why:** a successful upload or `processingState: VALID` does not establish
availability to every tester group. Internal distribution can be active while
external testers still require beta submission.

**How to apply:** follow relationship links returned by Apple rather than
guessing plural resource names. Verify the intended group's build membership
and beta state before telling the user the build is available.

## Enumeration without burning the submission limit

- `POST /v1/reviewSubmissions` then `POST /v1/reviewSubmissionItems` and read `errors[0].meta.associatedErrors` — it enumerates every missing field with its JSON pointer, the fastest authoritative checklist.
- **`reviewSubmissions` cannot be DELETEd (403 FORBIDDEN_ERROR) and an empty `READY_FOR_REVIEW` submission is NOT cancellable.** Creating a fresh submission per run therefore leaks empty drafts until the per-app concurrency limit (5) is hit, after which `CONCURRENT_REVIEW_SUBMISSION_LIMIT_EXCEEDED` blocks every new submission permanently. Instead, GET `/v1/apps/{id}/reviewSubmissions`, reuse an unsubmitted `READY_FOR_REVIEW` one, and add items to it. `reviewSubmissionItems` CAN be deleted (bogus id → 404, not 403).
- Submitting = stage the version item on that draft submission, then `PATCH /v1/reviewSubmissions/{id}` with `attributes.submitted: true`. A version with open blockers makes the item POST 409 (nothing is staged).
- Staging can move an editable version to `READY_FOR_REVIEW` before it is actually submitted. When replacing the selected build after a readiness check, unstage only that version's item from its unsubmitted draft, bind and verify the new build, then stage it again for fresh validation.
  **Why:** an already-staged item can make a readiness helper report success based on the previous build. `READY_FOR_REVIEW` is not evidence of a completed review submission; confirm `WAITING_FOR_REVIEW` after submitting.
- Replacing a queued version requires withdrawing its submitted review with `PATCH /v1/reviewSubmissions/{id}`, `attributes.canceled: true` (one L). Wait for cancellation to finish before editing. An editable existing version can be renamed and rebound to the newer processed build while retaining its screenshots and review account.
  **Why:** replacing the version restarts its review queue; unnecessarily creating a new version or review submission risks losing listing assets or exhausting the draft limit.
  **How to apply:** explain the queue restart, preserve review credentials, update any changed sign-in instructions, verify retained screenshot completeness and the selected build, then submit using an existing empty review draft.
- During withdrawal, fetching the individual review submission can transiently return 404 while the app's review-submission collection subsequently reports it as `COMPLETE`.
  **Why:** Apple's cancellation state propagates asynchronously; a temporary 404 does not establish that the submission was deleted or withdrawal failed.
  **How to apply:** confirm cancellation through the app's submission collection and an editable version state before replacing assets. Do not repeatedly cancel or create another submission in response to that 404.

## Field locations that surprise

- `contentRightsDeclaration` is an attribute of the **app** (`PATCH /v1/apps/{id}`), not appInfo.
- `primaryCategory` is an appInfo relationship set via `PATCH /v1/appInfos/{id}` with `relationships.primaryCategory`; a `PATCH .../relationships/primaryCategory` returns 403.
- `ageRatingDeclaration` id == **appInfo** id (fetch `/v1/appInfos/{id}/ageRatingDeclaration`), NOT the version id. Its attributes mix types: booleans (advertising, gambling, messagingAndChat, datingAndRelationships, socialMedia, userGeneratedContent, parentalControls, unrestrictedWebAccess, lootBox, ageAssurance, sharedLocation, healthOrWellnessTopics, socialMediaAgeRestricted) vs enum strings `NONE|INFREQUENT_OR_MILD|FREQUENT_OR_INTENSE` (contests, alcoholTobaccoOrDrugUseOrReferences, gamblingSimulated, gunsOrOtherWeapons, medicalOrTreatmentInformation, profanityOrCrudeHumor, sexualContent*/violence*/horrorOrFearThemes/matureOrSuggestiveThemes).
- Review info: `POST /v1/appStoreReviewDetails` with relationship `appStoreVersion` (one per version). `demoAccountName` and `demoAccountPassword` are BOTH required when `demoAccountRequired: true`. `contactPhone` must be `+` country code or it 409s.
- Pricing (free app): `POST /v1/appPriceSchedules` with `included` appPrices. Inline-created ids MUST use the literal local-id form `${local-id}`, else ENTITY_ERROR.INCLUDED.INVALID_ID. `appPriceSchedules` allows only CREATE and GET_INSTANCE (no UPDATE/DELETE) — an existing schedule's price cannot be changed through the public API; only create a schedule when the app has none. A price schedule entry is only evidence of the price it applies now/next; check base territory + each manual price's start/end dates (skip expired), not the mere presence of a zero-priced entry.
- Availability: `POST /v2/appAvailabilities` (v1 404s) and it requires a `territoryAvailabilities` relationship.

## Review-credential handling

Do not run full-page accessibility snapshots, DOM dumps, or screenshots on the App Review Information sign-in section. Apple's review Password control is not guaranteed to be masked in automation output.

**Why:** a browser accessibility snapshot included the review account's private key despite instructions to locate only field labels.

**How to apply:** let the user access credential fields directly. For API checks, inspect values only inside the authenticated process and emit presence/type booleans, never credentials or complete review-detail responses. A credential captured in diagnostics must be reported and treated as exposed; never repeat it in chat.

## Review attachments and asset commits

- A version's App Review detail accepts only ONE attachment (409 "max of 1 attachment"). To give reviewers several recordings, concatenate them into one video and cite timestamps in the review notes; delete the old attachment only after the combined file is ready.
- Asset commit PATCH (`uploaded: true`) should include `sourceFileChecksum` (MD5 hex of the bytes).
- A REJECTED version is still editable: rename its versionString to the new build's semver instead of creating a new version; it keeps screenshots, review credentials and attachment, and resubmission reuses the rejected (UNRESOLVED_ISSUES) review. To resubmit: first PATCH the REJECTED reviewSubmissionItem with `attributes.resolved: true` (→ READY_FOR_REVIEW), THEN PATCH the submission `submitted: true`. Skipping the resolve step returns a misleading 409 "Version is not ready to be submitted yet, please try again later" forever — retrying does not help.

## First subscriptions ride on the version (web UI only)

The app's FIRST subscriptions must be submitted together with an app version. `POST /v1/subscriptionSubmissions` returns 409 FIRST_SUBSCRIPTION_MUST_BE_SUBMITTED_ON_VERSION, and reviewSubmissionItems has no subscription relationship. A human must add them in the version page's "In-App Purchases and Subscriptions" section before submitting; otherwise Apple rejects under 2.1(b) "IAP products have not been submitted".

**How to apply:** before submitting any version whose build sells a never-reviewed subscription, have the user tick them on the version page; the API path works only after the first approval.

When the version is still in a rejected (UNRESOLVED_ISSUES) submission, the web UI puts the subscriptions into a separate draft submission and then reports "add an app version". Adding the version to that draft returns 409 ITEM_PART_OF_ANOTHER_SUBMISSION. To fix it, PATCH the rejected submission with `canceled: true`, POST the version item to the draft that holds the subscriptions, then PATCH that draft with `submitted: true`. Verified: the version and both subscriptions went to WAITING_FOR_REVIEW.

## Subscription apps need a Terms of Use link in the description

Apple's automated check rejects any version offering auto-renewable subscriptions unless every localization's App Description contains a working Terms of Use (EULA) link, or a custom EULA is set in App Store Connect. A privacy policy URL alone does not satisfy it. The description now carries the standard Apple EULA link, the site's terms and privacy links, and auto-renew wording; keep that block when editing copy.

## Public API vs web UI

- **App Privacy / data usages (`appDataUsages`)**: no public API path exists (all 404). Apple exposes only a private `PATCH /iris/v1/appDataUsages/{usageID}` contract usable from a web session. Treat App Privacy as an App Store Connect web-UI step.
- **Screenshots ARE API-uploadable** (`POST /v1/appScreenshotSets` then `POST /v1/appScreenshots` with asset upload operations). The API can upload them; the binding constraint is producing suitable image assets, which requires the app running on a device or simulator. Required sets follow the build's device families — with `supportsTablet: true` a build needs an iPad set as well as an iPhone set. Do not conflate "we cannot capture assets here" with "the API cannot upload".

**Why:** a Tap to Pay review package alone was insufficient because the app had never been submitted and first submission requires the whole listing.

**How to apply:** start any ASC submission work by enumerating missing fields via the reviewSubmission item error, then separate what the API can set (most listing fields, screenshots once you have assets) from what needs the web UI (App Privacy).

## Subscription review screenshot validation

Subscription review screenshots also enforce Apple's accepted image dimensions;
a real-device capture is not automatically an accepted upload size.

**Why:** genuine 828×1792 screenshots uploaded successfully but then failed
processing with `IMAGE_INCORRECT_DIMENSIONS`. Copies scaled proportionally to
1242×2688, encoded as 8-bit sRGB PNG without alpha, were accepted. Each
subscription has one review-screenshot relationship.

**How to apply:** preserve originals and all screen content, use only an exact
aspect-ratio-preserving resize to a documented accepted size, and replace only
the failed reservations created by the current upload. Commit the asset with
its MD5 checksum, then wait for `assetDeliveryState: COMPLETE`; an upload HTTP
success is not enough. Check the subscription's state separately. Attaching
review screenshots can make it `READY_TO_SUBMIT` without submitting any review.
