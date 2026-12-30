# Mobile encrypted-connection release gate

## What is enforced

The mobile entry point initializes Expo, installs the connection policy, then
loads the router and app/SDK consumers. Its development exception uses Metro's
`__DEV__ === true`, not a remotely supplied setting or app-variant string.

| Path                                                                     | Enforcement                                                                                                                                  |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Self-sown API, auth, orders, shipping, notifications, AI, price requests | Public HTTPS API configuration plus guarded global fetch                                                                                     |
| Cashu mint metadata, quotes and proofs                                   | Settings validation, mint-wallet consumption check, guarded SDK fetch, guarded SDK WebSockets                                                |
| Nostr reads, publication, NIP-65 and persisted session relays            | Guarded global WebSocket constructor; settings/publish validation                                                                            |
| NWC imports, saved wallet connections and direct wallet operations       | Every relay must pass URL validation, at import/save and before connection; a mixed secure/insecure list is rejected, not partially filtered |
| Nostr bunker                                                             | Existing shared signer requires WSS and accepts only HTTPS auth pages; its sockets also pass the global guard                                |
| Blossom probes and uploads                                               | HTTPS settings/publish checks and guarded fetch, including shared-package upload calls                                                       |
| Local photo reads                                                        | `file:`, `content:`, `data:` and `blob:` fetches remain local and use the original transport; this exception does not permit HTTP            |
| Native image/media loads and native SDK HTTP clients                     | Android network-security policy and iOS App Transport Security, in addition to applicable app checks                                         |

The guard rejects HTTP/WS, malformed or ambiguous URLs, and embedded URL
credentials before connecting. It does not silently upgrade a mint/relay/media
address: that might be a different service and could misdirect wallet activity.
Errors omit addresses and credentials and direct users to Settings → Account.

Saved insecure preferences remain visible and removable. Account settings warn
about blocked mint/relay/media entries and validate saved NWC connections before
refreshing them. Removing a mint preference does **not** erase its separately
stored ecash proofs or pending quotes. Such proofs can still be exported locally;
they are not automatically transferred to a purported HTTPS equivalent.

## Redirect protection

Release global fetch uses the installed `expo/fetch` transport with
`redirect: "error"`, regardless of a caller's requested redirect mode. This
rejects **all** redirects, including HTTPS-to-HTTPS. Custom services must provide
their final HTTPS endpoint. There is no retry to an insecure URL.

This transport choice matters: React Native's legacy XHR-backed fetch ignores
the redirect option. The installed Expo iOS fetch delegate cancels redirects
unless mode is `follow`, and sets a redirect error for `error`; its Android
implementation disables both `followRedirects` and `followSslRedirects`.
Do not replace this with a post-response URL check alone: that is too late to
prevent transmission. The final response URL check is defense in depth only.

Direct XHR initial URLs and WebSocket construction are checked as well. Native
redirects outside Expo fetch rely on platform network policy, not the JS
post-response check. No app HTTP API or inspected Cashu fetch path deliberately
bypasses the guarded fetch transport.

## Native configuration

- Android's main source-set manifest references a generated network-security
  configuration with `cleartextTrafficPermitted="false"` and system trust anchors.
  This applies to release builds even if app variant was not explicitly set.
  Only the Gradle debug resource overlay allows cleartext for Metro/dev services.
- The final config plugin replaces inherited iOS ATS settings instead of merging
  exception domains. Arbitrary loads, media and web-content exceptions are false.
  Production/staging disable local-network exceptions too; development app config
  enables local networking for Metro. Release JS still denies HTTP even when
  accidentally built using development app config.
- Development JS allows HTTP/WS only to explicit loopback/private-LAN addresses.
  Arbitrary public cleartext servers remain rejected in development.

## Verification and disclosure boundary

Run the focused URL/transport, native-config, account-settings, NWC, Cashu,
API-configuration and plain-JavaScript app-config tests, plus the mobile typecheck.
Tests check rejection before transport, persisted/imported values, mixed NWC
relays, caller attempts to follow redirects, local-development behavior, and
generated release/debug network-policy resources.

These source/config tests are **not** a rebuilt-device network capture. Before
changing Google Play's all-data-encrypted-in-transit answer:

1. Build new iOS/Android binaries and inspect the **merged** Android manifest,
   packaged network-security XML and final iOS Info.plist. No binary was rebuilt
   or submitted as part of this source change.
2. On release devices, test secure mint/NWC/relay/media operations, an HTTPS
   endpoint redirecting to HTTP, and insecure persisted settings. Test image
   redirects and IP-literal destinations as well as named hosts, because native
   transport behavior and ATS coverage differ by OS/API.
3. Verify payment, notification and OAuth SDK flows on those binaries. The
   installed Stripe bridge delegates payment networking to the vendor's native
   SDK; JS guards cannot prove that SDKs never use custom/raw transports.
   Stripe Terminal's encrypted reader communication and vendor TLS claims need
   platform/artifact-specific evidence, not an assumption from URL validation.
   Browser-based OAuth, processor onboarding and links open in the system browser;
   arbitrary onward browser navigation is not controlled by this fetch wrapper.
4. Reconcile the union of **all active distributed versions/tracks**. Existing
   version 1.1.0/code 58 does not acquire these changes retroactively. Do not mark
   all user data encrypted solely because this patch's tests pass.

This gate changes neither the set of data collected nor retention/deletion policy.
