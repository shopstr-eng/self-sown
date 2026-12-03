---
name: Mobile transport security
description: React Native redirect semantics and Expo global initialization affect encryption guarantees.
---

Do not use `redirect: "error"` on React Native's legacy XHR-backed fetch as proof
that redirects are blocked. Use a transport whose native redirect behavior has
been inspected, and finish Expo's runtime initialization before installing any
global connection policy.

**Why:** legacy RN fetch ignores the redirect option, and Expo installs fetch
polyfills during initialization. A guard installed before those polyfills can be
replaced later. A final response-URL check happens after potential disclosure.

**How to apply:** when changing the Expo/RN version or mobile entry point, verify
transport initialization order and native redirect handling again. Source tests
do not establish that already-distributed binaries or all vendor SDK traffic are
encrypted; reconcile active versions and verify actual release artifacts before
changing store disclosures.
