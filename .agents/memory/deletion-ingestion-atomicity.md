---
name: Deletion and ingestion atomicity
description: Why cache suppression must guard replacement deletes and dependent inventory writes, not only event inserts.
---

Deleted-event suppression must run before every destructive replacement or
dependent write, under the same per-owner lock and transaction as ingestion.
Inventory initialization must participate in that transaction, or independently
take the owner lock and verify an unsuppressed product still exists.

**Why:** An insert trigger alone can skip an old event only after a cache writer
has deleted the fresh replacement. Separately committed stock initialization can
also recreate inventory/history after account deletion. Direct-INSERT tests do
not exercise either side effect.

**How to apply:** Preserve the shared transaction boundary when changing cache
ingestion or adding cache-derived records. Test actual single/batch cache paths,
not just table inserts: newer records survive suppressed predecessors, and
concurrent deletion/ingestion cannot restore stock or history.
