---
name: Commit hook formats the whole repo
description: Why a small commit can OOM or leave many unrelated modified files
---

The pre-commit hook runs Prettier across the whole repository and runs related tests, which can pull in full lint. With the default Node heap it can run out of memory, and it leaves unrelated files reformatted but unstaged.

**Why:** the hook assumes the repo has no formatting drift.

**How to apply:** commit with NODE_OPTIONS='--max-old-space-size=4096', then confirm the tree was clean beforehand and inspect the leftover changes before discarding them.
