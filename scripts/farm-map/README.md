# Farm map seed

The prepared dataset contains public business contact details. Keep it out of git.

## Build the dataset

```bash
pnpm run farm-map:build-seed -- --enrich-limit 40
```

This reads the allowed sources, respects robots.txt, stops on HTTP 403 or 429, geocodes missing coordinates with the US Census batch geocoder, and writes:

- `scripts/farm-map/out/seed.json`
- `scripts/farm-map/out/report.json`

getrawmilk detail enrichment is resumable. Re-run with a higher `--enrich-limit` to continue. Already fetched detail pages are reused from `scripts/farm-map/.cache`.

## USDA

The public USDA download endpoints returned HTTP 403 from this environment. Do not try to get around that block.

Download the directories yourself from the USDA Local Food Directories data-sharing page:

https://www.usdalocalfoodportal.com/fe/datasharing/

Then rebuild with the saved files:

```bash
pnpm run farm-map:build-seed -- \
  --usda-onfarm /path/to/onfarm.json \
  --usda-csa /path/to/csa.json \
  --usda-farmersmarkets /path/to/farmersmarket.json
```

## Load after deploy

1. Deploy the farm map code. Do not publish directory records to Nostr relays.
2. Copy `seed.json` onto the server. Do not commit it.
3. Stage the listings as hidden:

```bash
DATABASE_URL=... pnpm run farm-map:load-seed -- --file /path/to/seed.json
```

The command is idempotent. It matches existing rows by source and source record id, and it does not overwrite a claimed seller pin.

4. An admin opens the Farm map queue, chooses **Load queue**, then **Approve import**. Approval makes the staged import listings visible.

For a local database only:

```bash
DATABASE_URL=postgresql://selfsown:selfsown@localhost:5432/selfsown \
  pnpm run farm-map:load-seed -- --file scripts/farm-map/out/seed.json --publish-local
```

`--publish-local` refuses any database URL that is not localhost.
