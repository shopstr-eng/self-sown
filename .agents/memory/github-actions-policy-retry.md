---
name: GitHub Actions policy and startup retries
description: Recovering a workflow rejected by a local-only action policy without broadening permissions unnecessarily.
---

Keep external actions explicitly allowlisted when relaxing a repository's local-only policy; do not enable all actions.

**Why:** the release operator authorized only the actions needed by the existing Android workflow, not unrestricted third-party workflow execution.

**How to apply:** GitHub rejects updates to the selected-actions list while `allowed_actions` remains `local_only`. Switch to `selected`, then immediately configure the approved patterns; restore `local_only` if configuring the list fails.

A run rejected at startup can become stuck in a misleading queued state after a rerun, with no jobs. GitHub can reject both cancellation endpoints with “Cannot cancel a workflow re-run that has not yet queued.”

**Why:** a fresh workflow dispatch successfully started while the rerun remained stuck.

**How to apply:** inspect jobs before treating queued status as active work. After fixing the policy, prefer a fresh dispatch if the original startup-failed run has no jobs and cannot be cancelled. Track the fresh run explicitly and avoid submitting duplicate artifacts if the original later resumes.

## Immutable release drafts

Resolve a draft release by listing authenticated releases, matching its requested tag, and then using its numeric release ID for reads and publication.

**Why:** a draft in this repository can have an `untagged-*` URL even with the correct requested tag. The tag lookup endpoint returned 404 after successful asset uploads; it was not evidence that the draft or assets were missing.

**How to apply:** resume only a draft targeting the expected build commit. Never overwrite existing assets: verify their sizes and SHA-256 digests against the local build outputs before publishing by numeric ID. Do not delete the draft to retry, since immutable-release tag names may not be reusable.
