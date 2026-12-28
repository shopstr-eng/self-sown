---
name: EAS mobile release gotchas
description: Cloud-build failure modes and credential conventions for EAS TestFlight/Play/APK releases of apps/mobile
---

Gotchas learned standing up EAS cloud builds (all cost failed builds to learn):

- **Toolchain is NOT preinstalled in this container:** `npm i -g eas-cli` (global bin lands at .config/npm/node_global/bin) and re-download `zsp` from GitHub releases to ~/bin each fresh container. `eas build:view <id> --json` (no --non-interactive) returns artifacts.buildUrl for APK download.

- **Adding a native npm dep to apps/mobile:** `cd apps/mobile && npx expo install <pkg>` works in this sandbox — it picks the SDK-compatible version and updates the pnpm lockfile cleanly (no package-lock.json artifact). Any new native module (e.g. @react-native-community/datetimepicker) means previously built dev clients and store builds lack it — a fresh EAS/dev-client build is required before the JS that imports it can run.

- **EAS workers evaluate app.config.ts without a TS transpiler.** `import type`, `as` casts, and type annotations die at READ_APP_CONFIG with "Unexpected token". Keep app.config.ts plain-JS-parseable (JSDoc types) and any file it imports (e.g. lib/api-configuration.js) plain CommonJS. Node ≥22 locally strips types so the failure is invisible locally.
  **Why:** local `node` + eas-cli accept TS configs; the worker doesn't.
- **credentials.json ios keys are Xcode target names, not bundle IDs.** For a managed Expo app the target is the sanitized app name (`SelfsownVendor`). A bundle-ID key passes local validation but the worker fails at CONFIGURE_XCODE_PROJECT with "Could not find target".
- **OpenSSL 3 p12 exports need legacy algorithms for EAS macOS workers:** `openssl pkcs12 -export -certpbe PBE-SHA1-3DES -keypbe PBE-SHA1-3DES -macalg SHA1` or keychain import fails with "could not verify the PKCS#12 MAC".
- **Repo enforces GitHub immutable releases:** create the release as draft, upload assets, then PATCH draft:false. A deleted release's tag name stays burned forever — pick a fresh tag.
  **Why:** deleting a partially prepared release can permanently prevent publishing that version tag.
  **How to apply:** GitHub's release list can briefly omit a successfully created draft. If creation succeeds but immediate lookup fails, verify the existing draft's tag and source commit, then resume the failed job rather than deleting or recreating it.
- **eas-cli flag drift:** `build`/`build:list` accept `--non-interactive`; `build:view` rejects it. `device:create` has NO non-interactive path at all ("stdin is not readable"): drive it under a pseudo-TTY — `script -qec "eas device:create" /dev/null < /tmp/eas.fifo` as a background task, with a holder (`exec 9>/tmp/eas.fifo; sleep N`) bundled into the SAME task so they can't be separated, then `printf 'answer\n' > /tmp/eas.fifo` per prompt. Never `pkill` a stuck flow (kills the agent shell); use the task kill.
- **`eas device:create` without Apple ID login:** set EXPO*ASC_API_KEY_PATH / EXPO_ASC_KEY_ID / EXPO_ASC_ISSUER_ID from the APP_STORE_CONNECT*\* secrets and the Apple ID/password prompt is skipped; remaining prompts are team type (Company/Organization), team ID (APPLE_TEAM_ID secret), and method (Website → registration URL the user opens on the iPhone). The stored ASC private key is newline-collapsed — reconstruct the PEM (strip markers, remove all whitespace, re-chunk body at 64 chars) to a temp .p8, verify with crypto.createPrivateKey, delete after.
- **TAP_TO_PAY_ON_IPHONE cannot be enabled via the ASC API** (verified: POST /v1/bundleIdCapabilities rejects it, 409 "not a valid value" — the public enum doesn't include it). EAS capability sync therefore fails on any iOS build carrying the proximity-reader entitlement. Fix: user enables the capability manually in the Developer portal (developer.apple.com → Identifiers → com.selfsown.mobile), then build with EXPO_NO_CAPABILITY_SYNC=1. Interactive credential prompts: team type → team ID → generate dist cert (y) → ad-hoc device list comes PRE-SELECTED (Space toggles OFF — just press Return).
- **First internal-distribution iOS build needs interactive credentials setup** ("couldn't find credentials suitable for internal distribution" in --non-interactive); run the pseudo-TTY FIFO pattern once, then the remote creds exist for later builds.
- **Tap to Pay builds must sign with DEVELOPMENT credentials:** the dev-restricted grant means the proximity-reader entitlement only lands in IOS_APP_DEVELOPMENT profiles — fresh ad-hoc profiles (even created after the capability is on) drop it, and fastlane fails "not found and could not be included in profile". Use scripts/build-ttp-dev-client.sh (swaps credentials.json to keys/dev-cert.p12 + keys/dev-profile.mobileprovision, restores after). Dev cert 24XG9MPXVD + profile were created via ASC API; Stripe Terminal podspec forces ios.deploymentTarget 16.0 via expo-build-properties in app.config.ts. To add a device: eas device:create, then POST a new IOS_APP_DEVELOPMENT profile with the extra UDID.
  **Update Nov 13 2026:** Apple granted the FULL publishing entitlement — store builds now use the normal distribution credentials (keys/dist-cert.p12 + keys/profile.mobileprovision, which carries the proximity-reader entitlement; verified cert-match + aps-environment production). Do NOT run the dev-cert swap script for App Store builds. Still build with EXPO_NO_CAPABILITY_SYNC=1 (capability remains untoggleable via ASC API). Dev clients still need the swap script.
- **credentials.json is shared across eas.json profiles** (keyed by Xcode target name), so dev and production builds cannot hold different local credentials simultaneously — the swap-and-restore script is the workaround.
- **Legacy Expo robot tokens only authenticate as `EXPO_TOKEN` env var** (not `EXPO_ACCESS_TOKEN`); account `shopstr-markets`, project `0b827bc9-9288-4747-b7d3-b811bb384860`.
- **Neither Apple nor Google let APIs create the app record itself** — the ASC app (com.selfsown.mobile) and Play Console app must be created in their web UIs by a human; eas submit only works after that.
- **Adding an iOS entitlement (e.g. associatedDomains) to app.config.ts invalidates the local provisioning profile** — production builds fail at "Run fastlane" with "doesn't include the X capability". Regenerate via ASC API: enable the capability on the bundle ID (POST /v1/bundleIdCapabilities), match the local dist cert by DER bytes (not serial — formats differ), POST /v1/profiles, overwrite keys/profile.mobileprovision. `eas submit` (unlike `build`) does NOT read profile env — export EAS_PROJECT_ID or it prompts "EAS project not configured" and dies in --non-interactive.

## .easignore replaces .gitignore

Every gitignored secret must be repeated in `.easignore`, or cloud builds upload it. Verify with `eas build:inspect --stage archive` (local only, uploads nothing) after changing it or adding secret files.

**Why:** builds before 2026-12-27 uploaded the signing keys and store service-account keys to Expo. EAS reads local credentials on this machine and does not need them in the archive.

## Store submission notes (Oct 2026)

- Expo build signing credentials and store-upload credentials are separate. A finished production build does not imply that the Expo submission tool has the Apple API key or Google Play service account it needs. Configure submission credentials on the production app record, without replacing build signing, staging, or Firebase credentials.
  **Why:** both production upload-key associations were absent despite successful signed builds and existing project secrets. Reuse the approved existing credentials; do not create replacement Apple or Google keys.
- A submission-only Expo Workflow must explicitly provide the production app variant, project ID, and API URL; it does not inherit the corresponding build profile's environment.
  **Why:** this app omits its Expo project association when the project ID is absent, causing the submission worker's credential-resolution step to fail despite a valid stored upload key. Exercise the actual app config under the submission environment, not only YAML validation.
- The Android MCP submission callback can fail before creating a submission with the mutually exclusive `googleServiceAccountKeyId`/`googleServiceAccountKeyJson` conflict. Keep that failure distinct from Google Play rejecting an upload, and use the connected Expo Workflow submission path rather than rebuilding a verified artifact.
  **Why:** the conflict is in the submission request, not the AAB or its signature.
- Play Console no longer has "Setup → API access" (page removed). Grant the service account via Play Console → Users & permissions → Invite new users (service account email as the address; no acceptance needed). Permissions: "View app information (read-only)" + "Release apps to testing tracks" (+ "Manage production releases" if automating prod).
- The GCP project must ALSO have the Google Play Developer API enabled (console.cloud.google.com/apis/library/androidpublisher.googleapis.com) or fastlane supply fails PERMISSION_DENIED.
- Google Play production permission is separate from successful internal uploads. A bundle upload and even a production-track update can succeed inside an edit while validation or commit returns 403. Draft apps also reject non-draft releases.
  **Why:** testing-track access did not authorize saving a production release; an uncommitted edit is not a saved Play Console release.
  **How to apply:** verify production-release permissions and initial Play Console setup before promising production submission. Report an uploaded bundle separately from a successfully committed release.
  App contact-detail updates can likewise succeed inside an edit while validation returns 403. Production-release access does not establish store-listing permission; report contact details as saved only after commit and a fresh read succeed.
- A successful empty-edit validation or saved production draft does not prove that Google will accept a production review submission.
  **Why:** Google can accept the bundle and commit its draft while rejecting validation of the intended completed release because the app itself is still a draft.
  **How to apply:** validate the intended release in a disposable edit without committing it when checking readiness; preserve the saved draft and report initial Console setup separately from API permissions.
- `eas submit` iOS requires ascAppId in eas.json once the ASC app record exists; look it up with GET /v1/apps?filter[bundleId]=... via the ASC API key (script pattern in scripts/provision-ios-credentials.mjs).
- iOS submit IPA upload can run 20-30 min with no incremental log output — it's not hung; poll the process, not the log.

## Play Console pending changes versus incomplete setup

Publishing overview entries such as “Complete Data safety questionnaire” or “Submit new questionnaire” can describe saved declaration changes awaiting review, not missing work.

**Why:** Reading those action-shaped labels as blockers incorrectly suggested that completed declarations needed to be answered again.

**How to apply:** Use the actual dashboard checklist and release validation errors to identify blockers. Complete the existing draft's operational release-review flow, then verify submission in Publishing overview. “Changes in review” with quick checks running confirms submission, not completed review or approval.

## Firebase/FCM wiring (Oct 2026)

- google-services.json lives in apps/mobile/keys/ (git-ignored) and is uploaded as an EAS file-type env var `GOOGLE_SERVICES_JSON` scoped to the **production** environment ONLY — the staging package (com.selfsown.mobile.staging) is not registered in Firebase, so preview/dev profiles must not see it. app.config.ts gates `googleServicesFile` on the env var; EAS materializes file-type vars on the worker and the env value is the file path (exactly what googleServicesFile expects).
- google-services.json only configures the CLIENT. Expo push delivery (server → exp.host → FCM) needs the FCM v1 **service-account key** (Firebase console → Project settings → Service accounts → Generate new private key — a different JSON) uploaded to EAS credentials.
- Builds made before this wiring (Android build 6, the first Play submission) have no FCM config — push is dead in them; build 7+ carries it.

## Zapstore (Nostr app store) publishing (Oct 2026)

- zsp binary: use official `zapstore/zsp` releases (linux-amd64; NOT zapstore/zapstore-cli). CLI behavior is version-specific: v2.0.1 required an explicit `release_source`, but v2.1.0 successfully discovers the published GitHub APK from `repository` alone. `publish` takes a YAML config, not an APK positional argument. Keep local paths out of the committed root config. Verify an official binary's GitHub asset digest before executing it.
- zapstore.yaml pubkey is npub (bech32); env has hex — convert (NIP-19) when generating the file.
- Signing: SIGN_WITH env = self-sown nsec (secret SELF_SOWN_NSEC; ENCRYPTION_NSEC is a DIFFERENT key — verified by deriving pubkey and comparing to NEXT_PUBLIC_SELF_SOWN_PK).
- Cert linking (NIP-C1): `zsp identity --link-key` chokes on JKS ("invalid digest") — convert to PKCS12 with keytool first (`-importkeystore -deststoretype PKCS12`); PKCS12 uses ONE password (store pass). KEYSTORE_PASSWORD env avoids prompts.
- EAS keystore fetch: GraphQL app.byId → androidAppCredentials(filter:{applicationIdentifier}) → androidAppBuildCredentialsArray → androidKeystore {keystore(base64), keystorePassword, keyAlias, keyPassword}.
- Relay publishing can appear to hang/lose the shell in this sandbox — verify by QUERYING the relay (SimplePool querySync kinds 30509/32267/30063 by pubkey), never by exit code or log.
- **zsp v2.1 release verification:** use `check --json` before publishing to confirm APK hash/version/certificate, existing C1 proof, signer, authorization, and currently published version code. Pin publishing to the expected APK hash. A successful `publish` can report `pending`; a subsequent read-only `check` reporting the expected `published_version_code` with no next step confirms the live listing advanced.
  **Why:** relay acceptance is not the same as listing publication, and the latest GitHub asset can change independently of a previous binary check.

## GitHub-sourced iOS signing

Use the existing verified App Store certificate and Tap to Pay profile stored in Expo for GitHub-sourced production builds. Keep development signing separate; do not regenerate or replace the production profile merely to make cloud builds work.

**Why:** GitHub clones omit ignored local signing files, so local credential selection fails before compilation. The release operator approved persistent Expo storage of the existing distribution credentials. A newly generated profile may silently lose Tap to Pay.

**How to apply:** production builds should reuse the approved remote App Store credential pair; keep capability synchronization disabled. Compare uploaded signing material against the verified originals and still inspect the finished IPA before submission.

## Remote app version source (appVersionSource: "remote")

- Remote Expo counters do not include build numbers issued by GitHub Actions. Before an Expo build, reconcile the counter against every distribution channel, including GitHub/Zapstore, then let auto-increment issue the next unused code.
  **Why:** GitHub had issued a newer Android code than Expo knew about; blindly incrementing Expo's counter would have reused that code for a different artifact.
- The store semver shown on a build comes from the `version` field in app.config.ts **at upload time** — bumping it locally and recommitting is what re-labels a release. `eas build:version:set` only sets the remote **build number** (iOS buildNumber / Android versionCode), NOT the semver, and for Android its prompt expects a plain integer.
- `build:version:set` is interactive-only: `--version` is not a flag, stdin pipes are rejected ("stdin is not readable"), and piping through `script -qec` mangles input ("0.3.2" arrived as "32", silently bumping Android versionCode 19→32). Cosmetic only (versionCode just needs to increase), but avoid the prompt entirely unless driving a real TTY.
- `eas build:list`/`build:view` need `EAS_PROJECT_ID` exported in non-interactive shells, same as `eas submit`.
