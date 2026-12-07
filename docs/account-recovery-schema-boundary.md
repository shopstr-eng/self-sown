# Account recovery bootstrap boundary

The supported recovery-token format is `email` + unique opaque `token`, with
`expires_at` and `used`. Both the runtime bootstrap and `db/schema.sql` create
this format on an empty database. Recovery still requires the separate recovery
key; reset keeps the existing v2 credential encryption and password hashing.

## Existing installations

This change does **not** run an ALTER, UPDATE, DELETE, rename, backfill, or
token conversion against existing token tables. `CREATE TABLE IF NOT EXISTS`
leaves the deployed email/token table and all outstanding tokens unchanged,
including installations with the extra nullable `token_hash` column from the
old bootstrap. No deployed data was changed while implementing this fix.

An installation that already created the erroneous pubkey/token_hash-only
table is a separate migration boundary: its hashes cannot safely be turned
into bearer tokens, and public keys must not be guessed into email identities.
Before repairing such an installation, inspect its column constraints and
row counts, back up the table, determine whether any other writer uses it,
and review an explicit additive migration. Preserve those rows; do not drop
or rename columns or claim that a hash is a usable token. This fix deliberately
does not automatically migrate that incompatible format.

## Regression verification

`__tests__/api/auth/recovery-db.test.ts` runs the real request, verify and reset
handlers against an explicitly supplied isolated PostgreSQL database:

```
RECOVERY_TEST_DATABASE_URL=<isolated database> pnpm exec jest \
  __tests__/api/auth/recovery-db.test.ts --runInBand --no-coverage
```

The suite bootstraps the full runtime schema and exercises both a fresh table
and a historical email/token fixture, including preservation of old tokens.
It must never be pointed at a shared development or production database:
the suite replaces recovery tables and creates synthetic credentials.
