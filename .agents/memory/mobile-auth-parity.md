---
name: Mobile authentication parity
description: Required mobile sign-in hierarchy and handling of remote seller keys.
---

The user requires mobile sign-in to follow the web flow: email and OAuth in the main sign-in/sign-up menu, with Nostr opening a separate list and a Back action returning to that main menu.

**Why:** the user explicitly reinforced this hierarchy while requesting OAuth parity; presenting all Nostr methods alongside the primary sign-in choices does not satisfy the requested flow.

**How to apply:** preserve the chosen sign-in/sign-up mode when entering and leaving the Nostr submenu, including native back navigation. Browser extension signers are not available within a native app.

A remote signer's client transport key is not the seller's private key and must never be presented as a seller backup or submitted to private-key export/delegation features.

**Why:** remote signing deliberately keeps the seller's key outside the app. Treating the connection key as that identity can silently authorize the wrong account.

**How to apply:** signing, authentication proofs, and message encryption/decryption must use the remote signer; private-key recovery/export features must explain that recovery belongs in the external signer.
