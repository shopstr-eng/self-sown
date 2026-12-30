# Installed-app OAuth interruption checks

## Status

**User-reported pass.** After receiving the installed-app runner, the user
confirmed: “I tested and it passes, continue.” Device testing was performed
outside this workspace; no device/build identifiers or result reports were
provided, so this is user confirmation, not independently captured device
evidence. The workspace checks passed (five runner self-tests and ten existing
OAuth unit tests). Parser tests, runner self-tests, and HTTP probes alone do not
verify OS behavior. For future candidate builds, rerun both platform matrices
below and retain their private result reports.

## What this runs

`scripts/oauth-installed-e2e.mjs` drives an **existing Appium native session**.
It does not use Expo Go, mock OAuth, inject a seller session, read SecureStore,
or synthesize successful callbacks. A person completes provider authentication
directly on the device, including MFA and account selection. The runner asserts
the actual full public seller identity displayed by the app, not just the email
or a successful navigation.

For **each provider on each platform**, it checks:

| Interruption                                 | Required result                                                                                                             |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Native browser Cancel/Done or Android Back   | All sign-in buttons become usable without relaunch; retry signs into A                                                      |
| Home → foreground, then cancellation         | Sheet can be dismissed; controls recover; retry signs into A                                                                |
| Home → foreground, then completion           | Original session signs into A, or OS dismissal allows a fresh successful attempt                                            |
| Terminate while authorization is open        | Completing an old browser callback cannot sign in after losing the verifier; relaunch is signed out; fresh attempt succeeds |
| Four rapid taps                              | No stacked sign-in sheets or stuck lock after cancellation; fresh attempt succeeds                                          |
| A → sign out → cancel old provider sheet → B | Full identity is B, still B after termination/relaunch, signed out after logout/relaunch                                    |

The process-interruption case intentionally accepts failure of the old attempt:
the verifier is memory-only. Do not persist it or relax state binding to make
cold callbacks succeed.

## Prerequisites

- A physical device or simulator/emulator capable of **real** Google and Apple
  browser authentication, in English. Both providers are offered on both OSes.
  If a provider blocks simulators, use a physical test device; do not bypass it.
- Install the candidate standalone release/preview binary, not a stale build or
  a dev-client bundle. Record its build number and source revision independently.
  The binary must use the intended real HTTPS API host and the
  `selfsown://oauth-return` scheme. No backend changes or deployment are required.
- Two dedicated test identities **per provider**, already mapped to known,
  distinct seller public keys (A and B). Obtain expected npubs independently
  from the existing test-account records, not from this run's sign-in result.
  Provider B must not be linked to A's seller identity.
- Node 22+, a locally managed Appium 2/3 server, and its XCUITest (iOS) or
  UiAutomator2 (Android) driver. No project dependency changes are needed.
- Create a native Appium session for the installed app with `noReset: true`,
  `fullReset: false`, `autoLaunch: false`, `newCommandTimeout: 600`, and
  `printPageSourceOnFindFailure: false` (all prefixed `appium:`). Supply
  `platformName`, the appropriate automation name and device UDID; for Android
  use `appium:appPackage`, for iOS use `appium:bundleId`.
  Activate the installed app before beginning. Retain the returned session ID.
- Do not enable browser/webview debugging, Appium request/response logs, driver
  debug logs, page-source dumps, screenshots, video, or cloud session recording
  while signing in. Keep the server on loopback; use a private SSH tunnel for a
  remote device lab. Never paste passwords, MFA codes, nsecs, or callback URLs
  into the terminal, chat, capabilities, fixtures, reports, or version control.

## Run

From the repository root on the device host, replace placeholders with the session
ID, public npubs, and non-sensitive build label. The app ID is
`com.selfsown.mobile` (production) or `com.selfsown.mobile.staging` (preview).

```sh
mkdir -p generated-artifacts
APPIUM_URL=http://127.0.0.1:4723 \
OAUTH_E2E_REPORT=generated-artifacts/oauth-ios.json \
node apps/mobile/scripts/oauth-installed-e2e.mjs \
  ios SESSION_ID com.selfsown.mobile BUILD_LABEL \
  GOOGLE_A_NPUB GOOGLE_B_NPUB APPLE_A_NPUB APPLE_B_NPUB
```

Repeat using `android`, its session ID, and a different report filename.
For an Appium server configured with `/wd/hub`, include that in `APPIUM_URL`.
Do not pass credentials as arguments. Read the device prompts and authenticate
only as the named A/B test account; the runner never types into provider pages.
OS browser permission prompts must be accepted manually. During account switching,
use the provider's account chooser or sign out of the provider in the browser
privately if needed. Never accept a cached A login when the prompt asks for B.

The runner controls cancellation, Home/foreground, termination, activation, rapid
taps, in-app logout, and identity checks. It deliberately pauses before OS actions
so they occur while a real provider sheet is open. Leave the sheet at the stated
stage; do not manually relaunch or navigate around a failed assertion. A stacked
sheet, wrong identity, stuck button, timeout, or device command failure stops the
run with a nonzero exit. Investigate the device privately, fix the issue, and run
the entire platform matrix again.

The output report contains only platform/build metadata, passed scenario names,
and whether the old browser callback was actually delivered.
An interrupted run is `incomplete`, never a pass. Keep reports private in
`generated-artifacts/` (already ignored by Git and deployment). Record whether the
OS closed the browser on termination or allowed the late-callback path. If it
closed the browser, the runner records that limitation and exits nonzero with
`incomplete`; repeat on a device supporting late-callback delivery.
After testing, sign out of the app and provider test accounts, and delete the
Appium session. The runner never clears device data or modifies real accounts.

## Cheap runner checks

```sh
node --test apps/mobile/scripts/oauth-installed-e2e.test.mjs
```

These only validate runner orchestration and error redaction. They do **not**
establish that either platform passed.
