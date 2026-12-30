import { verifyEvent, type Event } from "nostr-tools";
import type { PoolClient, Pool } from "pg";
import {
  normalizeDeletionScope,
  DEFAULT_SELLER_RELAYS,
  type DeletionCategory,
  type DeletionReceipt,
  type DeletionScope,
  type DeletionRelayResult,
} from "@self-sown/domain";
import { PRIVACY_EVENT_TABLES } from "./schema";

type Target = { id: string; pubkey: string; kind: number; tags: string[][] };
type Stored = {
  id: string;
  owner_pubkey: string;
  scope: DeletionScope;
  cutoff: string;
  receipt: DeletionReceipt;
  targets: Target[];
  signed_events: Event[];
  created_at: Date;
};
const KINDS: Record<DeletionCategory, number[]> = {
  content: [0, 30019, 30402, 30023, 31555, 1984, 1111, 34550, 4550],
  messages: [1059],
  contacts: [],
  analytics: [],
  preferences: [10002, 10063, 30405],
};
// Only owner-scoped, non-financial data. Money/recovery records are not cascaded away.
const OWNED: Record<DeletionCategory, [string, string][]> = {
  content: [
    ["scheduled_blog_posts", "pubkey"],
    ["seller_calendars", "seller"],
  ],
  messages: [["seller_order_states", "seller_pubkey"]],
  contacts: [
    ["notification_emails", "pubkey"],
    ["popup_email_captures", "seller_pubkey"],
    ["email_flows", "seller_pubkey"],
    ["sms_order_consents", "buyer_pubkey"],
    ["sms_user_consents", "pubkey"],
    ["sms_consent_events", "pubkey"],
  ],
  analytics: [
    ["email_flow_clicks", "seller_pubkey"],
    ["email_flow_opens", "seller_pubkey"],
    ["email_flow_conversions", "seller_pubkey"],
    ["affiliate_clicks", "seller_pubkey"],
    ["cart_reports", "seller_pubkey"],
  ],
  preferences: [
    ["shop_slugs", "pubkey"],
    ["custom_domains", "pubkey"],
    ["email_sender_domains", "pubkey"],
    ["shipping_defaults", "pubkey"],
    ["shipping_parcel_templates", "pubkey"],
    ["shipping_oauth_connections", "pubkey"],
    ["shipping_oauth_states", "pubkey"],
    ["square_oauth_connections", "pubkey"],
    ["square_oauth_states", "pubkey"],
    ["stripe_connect_accounts", "pubkey"],
    ["discount_codes", "pubkey"],
    ["sms_seller_alerts", "pubkey"],
  ],
};
export const RETAINED = [
  "Wallet bearer proofs, wallet-event backups, pending quotes and escrow recovery records are retained to avoid destroying funds. Export funds before requesting their separate removal through support@self-sown.com.",
  "Payment, subscription, shipping-label, affiliate settlement and anti-fraud/idempotency records require retention or manual review for fulfillment, disputes and financial obligations. Contact support@self-sown.com with this request ID for review; no fixed deletion deadline is promised.",
  "Unsubscribe/suppression records are retained to avoid sending unwanted email. Records not verifiably linked to your public key require ownership review; an email address alone is not proof.",
  "Other authors' relay messages, third-party media copies, processor records and backups are outside this automatic deletion. Relay acceptance is a request acknowledgement, not proof of erasure.",
];

export class DeletionError extends Error {
  constructor(
    message: string,
    public status = 400
  ) {
    super(message);
  }
}
function kinds(scope: DeletionScope) {
  return [...new Set(scope.categories.flatMap((c) => KINDS[c]))];
}
function validRelays(input: unknown): string[] {
  if (!Array.isArray(input) || input.length > 30)
    throw new DeletionError("Provide at most 30 relay URLs.");
  return input.map((value) => {
    if (typeof value !== "string" || value.length > 500)
      throw new DeletionError("Invalid relay URL.");
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new DeletionError("Invalid relay URL.");
    }
    if (url.protocol !== "wss:" || url.username || url.password)
      throw new DeletionError("Use WSS relay URLs without credentials.");
    return url.toString();
  });
}
async function exists(db: PoolClient, table: string) {
  return Boolean(
    (await db.query("SELECT to_regclass($1) AS relation", [table])).rows[0]
      ?.relation
  );
}
async function obligations(db: PoolClient, owner: string): Promise<string[]> {
  const blockers: string[] = [];
  const checks = [
    [
      "pro_memberships",
      "pubkey=$1 AND stripe_subscription_id IS NOT NULL AND status NOT IN ('free','hidden') AND NOT cancel_at_period_end",
      "Cancel your renewing membership in Settings → Membership before deleting your account.",
    ],
    [
      "subscriptions",
      "(seller_pubkey=$1 OR buyer_pubkey=$1) AND status IN ('active','trialing','past_due','unpaid','paused','pending','incomplete')",
      "Cancel active product subscriptions before deleting your account.",
    ],
    [
      "cashu_escrow_registrations",
      "(seller_pubkey=$1 OR buyer_pubkey=$1) AND status='locked'",
      "Resolve locked escrow funds before deleting your account.",
    ],
    [
      "mcp_orders",
      "(seller_pubkey=$1 OR buyer_pubkey=$1) AND payment_status IN ('paid','processing') AND order_status NOT IN ('delivered','completed','canceled','cancelled','refunded')",
      "Complete or resolve paid/processing orders before deleting your account.",
    ],
  ] as const;
  for (const [table, where, message] of checks) {
    if (
      (await exists(db, table)) &&
      (await db.query(`SELECT 1 FROM ${table} WHERE ${where} LIMIT 1`, [owner]))
        .rowCount
    )
      blockers.push(message);
  }
  return blockers;
}
function templates(
  targets: Target[],
  owner: string,
  cutoff: number
): DeletionReceipt["templates"] {
  const owned = targets.filter((t) => t.pubkey === owner);
  const result: DeletionReceipt["templates"] = [];
  for (let start = 0; start < owned.length; start += 200) {
    const tags: string[][] = [];
    for (const event of owned.slice(start, start + 200)) {
      tags.push(["e", event.id], ["k", String(event.kind)]);
      if (
        event.kind === 0 ||
        event.kind === 3 ||
        (event.kind >= 10000 && event.kind < 20000) ||
        (event.kind >= 30000 && event.kind < 40000)
      ) {
        const d =
          event.kind >= 30000
            ? (event.tags.find((tag) => tag[0] === "d")?.[1] ?? "")
            : "";
        tags.push(["a", `${event.kind}:${owner}:${d}`]);
      }
    }
    result.push({
      kind: 5,
      created_at: cutoff,
      content: "Self-sown user requested data deletion.",
      tags,
    });
  }
  return result;
}
async function getRequest(
  db: PoolClient,
  owner: string,
  id: string,
  lock = false
): Promise<Stored> {
  const row = (
    await db.query(
      `SELECT * FROM privacy_deletion_requests WHERE id=$1 AND owner_pubkey=$2${lock ? " FOR UPDATE" : ""}`,
      [id, owner]
    )
  ).rows[0];
  if (!row) throw new DeletionError("Deletion request not found.", 404);
  return row;
}
async function removeRecoveryTokens(db: PoolClient, owner: string) {
  const columns = (
    await db.query(`SELECT attname FROM pg_attribute
    WHERE attrelid='account_recovery_tokens'::regclass AND attnum>0 AND NOT attisdropped
    AND attname IN ('pubkey','email')`)
  ).rows.map((row: { attname: string }) => row.attname);
  if (!columns.length)
    throw new Error("Unrecognized recovery token ownership schema.");
  if (columns.includes("pubkey"))
    await db.query("DELETE FROM account_recovery_tokens WHERE pubkey=$1", [
      owner,
    ]);
  if (columns.includes("email")) {
    // Legacy tokens identify a mailbox, not a key. Only remove unambiguously
    // owned tokens, using server-held recovery records rather than caller email.
    await db.query(
      `DELETE FROM account_recovery_tokens t USING account_recovery r
      WHERE t.email=r.email AND r.pubkey=$1
      AND NOT EXISTS(SELECT 1 FROM account_recovery other
        WHERE other.email=t.email AND other.pubkey<>$1)`,
      [owner]
    );
  }
}
export async function prepareDeletion(
  db: PoolClient,
  owner: string,
  id: string,
  raw: unknown,
  relayInput: unknown
): Promise<DeletionReceipt> {
  const scope = normalizeDeletionScope(raw);
  const requestedRelays = validRelays(relayInput);
  const previous = (
    await db.query("SELECT * FROM privacy_deletion_requests WHERE id=$1", [id])
  ).rows[0] as Stored | undefined;
  if (previous) {
    if (
      previous.owner_pubkey !== owner ||
      JSON.stringify(previous.scope) !== JSON.stringify(scope)
    )
      throw new DeletionError(
        "Request ID already belongs to a different scope.",
        409
      );
    return previous.receipt;
  }
  const cutoff = Math.floor(Date.now() / 1000);
  const selectedKinds = kinds(scope);
  const targets: Target[] = [];
  let oversizedAddress = false;
  for (const table of PRIVACY_EVENT_TABLES) {
    if (table === "wallet_events") continue;
    const rows = await db.query(
      `SELECT id,pubkey,kind,
      CASE WHEN kind BETWEEN 30000 AND 39999 THEN jsonb_build_array(jsonb_build_array('d',
        left(COALESCE((SELECT tag->>1 FROM jsonb_array_elements(tags) tag WHERE tag->>0='d' LIMIT 1),''),1025)))
      ELSE '[]'::jsonb END AS tags FROM ${table}
      WHERE kind=ANY($2::int[])
      AND (pubkey=$1 OR (kind=1059 AND tags @> $3::jsonb)) LIMIT 20001`,
      [owner, selectedKinds, JSON.stringify([["p", owner]])]
    );
    targets.push(
      ...rows.rows.map((row: Target) => {
        if ((row.tags[0]?.[1]?.length ?? 0) > 1024) oversizedAddress = true;
        return {
          id: row.id,
          pubkey: row.pubkey,
          kind: row.kind,
          // Keep only the address reference, never a copy of the deleted event's content/tags.
          tags: row.tags.filter((tag) => tag[0] === "d").slice(0, 1),
        };
      })
    );
  }
  const knownRelayRows = await db.query(
    "SELECT tags FROM config_events WHERE pubkey=$1 AND kind=10002 ORDER BY created_at DESC LIMIT 1",
    [owner]
  );
  const known = (knownRelayRows.rows[0]?.tags ?? [])
    .filter((t: string[]) => t[0] === "r")
    .map((t: string[]) => t[1]);
  const relayCandidates = [...requestedRelays];
  for (const relay of known) {
    try {
      relayCandidates.push(...validRelays([relay]));
    } catch {
      /* Invalid imported relay is not a connection target. */
    }
  }
  const relays = [
    ...new Set([
      ...relayCandidates,
      ...validRelays([...DEFAULT_SELLER_RELAYS]),
    ]),
  ];
  const blockers = scope.mode === "account" ? await obligations(db, owner) : [];
  if (oversizedAddress)
    blockers.push(
      "An unusually large event address needs assisted processing. Contact support@self-sown.com."
    );
  if (relays.length > 100)
    blockers.push(
      "More than 100 known relays need assisted processing. Contact support@self-sown.com."
    );
  if (targets.length > 20000)
    blockers.push(
      "This request needs assisted processing because it covers more than 20,000 cached events. Contact support@self-sown.com."
    );
  const counts: Record<string, number> = { cachedEvents: targets.length };
  for (const category of scope.categories) {
    for (const [table, column] of OWNED[category]) {
      counts[table] = Number(
        (
          await db.query(`SELECT count(*) FROM ${table} WHERE ${column}=$1`, [
            owner,
          ])
        ).rows[0]?.count ?? 0
      );
    }
  }
  const deletionTemplates =
    targets.length > 20000 || oversizedAddress
      ? []
      : templates(targets, owner, cutoff);
  if (Buffer.byteLength(JSON.stringify(deletionTemplates)) > 4 * 1024 * 1024)
    blockers.push(
      "The deletion reference batch needs assisted processing. Contact support@self-sown.com."
    );
  const receipt: DeletionReceipt = {
    id,
    ...scope,
    status: "prepared",
    eventCount: targets.length,
    counts,
    blockers,
    retained: [...RETAINED],
    relays,
    relayResults: [],
    templates: deletionTemplates,
  };
  await db.query(
    `INSERT INTO privacy_deletion_requests(id,owner_pubkey,scope,cutoff,receipt,targets)
    VALUES($1,$2,$3,$4,$5,$6)`,
    [
      id,
      owner,
      JSON.stringify(scope),
      cutoff,
      JSON.stringify(receipt),
      JSON.stringify(targets),
    ]
  );
  return receipt;
}
async function removeOwned(
  db: PoolClient,
  owner: string,
  scope: DeletionScope,
  cutoff: number,
  targets: Target[]
) {
  const selected = kinds(scope);
  await db.query(
    `INSERT INTO privacy_deleted_events(owner_pubkey,event_id)
    SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING`,
    [owner, targets.map((t) => t.id)]
  );
  for (const kind of selected)
    await db.query(
      `INSERT INTO privacy_event_suppressions(owner_pubkey,kind,through_time)
    VALUES($1,$2,$3) ON CONFLICT(owner_pubkey,kind) DO UPDATE SET through_time=GREATEST(privacy_event_suppressions.through_time,EXCLUDED.through_time)`,
      [owner, kind, cutoff]
    );
  for (const table of PRIVACY_EVENT_TABLES) {
    if (table === "wallet_events") continue;
    await db.query(
      `DELETE FROM ${table} WHERE kind=ANY($2::int[]) AND (created_at<=$3 OR id=ANY($5::text[]))
      AND (pubkey=$1 OR (kind=1059 AND tags @> $4::jsonb))`,
      [
        owner,
        selected,
        cutoff,
        JSON.stringify([["p", owner]]),
        targets.map((t) => t.id),
      ]
    );
  }
  if (scope.categories.includes("content")) {
    await db.query(
      "DELETE FROM inventory_log WHERE product_id IN (SELECT product_id FROM inventory WHERE seller_pubkey=$1)",
      [owner]
    );
    await db.query("DELETE FROM inventory WHERE seller_pubkey=$1", [owner]);
  }
  if (scope.categories.includes("contacts")) {
    // Engagement rows have no FK in older schemas; remove them before enrollment.
    for (const table of [
      "email_flow_clicks",
      "email_flow_opens",
      "email_flow_conversions",
    ])
      await db.query(
        `DELETE FROM ${table} WHERE enrollment_id IN
        (SELECT e.id FROM email_flow_enrollments e JOIN email_flows f ON f.id=e.flow_id
        WHERE f.seller_pubkey=$1 OR e.recipient_pubkey=$1)`,
        [owner]
      );
    await db.query(
      `DELETE FROM email_flow_enrollments WHERE recipient_pubkey=$1 OR
      flow_id IN (SELECT id FROM email_flows WHERE seller_pubkey=$1)`,
      [owner]
    );
  }
  if (scope.categories.includes("analytics"))
    await db.query("DELETE FROM cart_reports WHERE buyer_pubkey=$1", [owner]);
  if (scope.categories.includes("messages")) {
    await db.query(
      "DELETE FROM mobile_notification_activity WHERE recipient_pubkey=$1",
      [owner]
    );
    // Keep settlement identifiers/amounts, not unnecessary completed-order PII.
    await db.query(
      `UPDATE mcp_orders SET buyer_email=NULL,shipping_address=NULL
      WHERE buyer_pubkey=$1 AND (order_status IN ('delivered','completed','canceled','cancelled','refunded') OR payment_status='refunded')`,
      [owner]
    );
    await db.query(
      `UPDATE subscriptions SET buyer_email='deleted@invalid',shipping_address=NULL
      WHERE buyer_pubkey=$1 AND status IN ('canceled','incomplete_expired')`,
      [owner]
    );
  }
  if (scope.categories.includes("contacts")) {
    const phones = `(
         SELECT phone FROM sms_user_consents WHERE pubkey=$1 AND phone IS NOT NULL
         UNION
         SELECT phone FROM sms_seller_alerts WHERE pubkey=$1 AND phone IS NOT NULL
         UNION
         SELECT phone FROM sms_order_consents WHERE buyer_pubkey=$1 AND phone IS NOT NULL
       )`;
    const unshared = `${phones} AND phone NOT IN (
         SELECT phone FROM sms_user_consents WHERE pubkey<>$1 AND phone IS NOT NULL
         UNION
         SELECT phone FROM sms_seller_alerts WHERE pubkey<>$1 AND phone IS NOT NULL
         UNION
         SELECT phone FROM sms_order_consents WHERE buyer_pubkey<>$1 AND phone IS NOT NULL
       )`;
    if (await exists(db, "sms_phone_consents")) {
      await db.query(
        `DELETE FROM sms_phone_consents WHERE phone IN ${unshared}`,
        [owner]
      );
    }
    if (await exists(db, "sms_consent_events")) {
      await db.query(
        `DELETE FROM sms_consent_events WHERE pubkey IS NULL AND phone IN ${unshared}`,
        [owner]
      );
    }
  }
  for (const category of scope.categories)
    for (const [table, column] of OWNED[category])
      await db.query(`DELETE FROM ${table} WHERE ${column}=$1`, [owner]);
  await db.query(
    `DELETE FROM failed_relay_publishes WHERE owner_pubkey=$1
    AND (event_data::jsonb->>'kind')::int=ANY($2::int[])`,
    [owner, selected]
  );
  if (scope.mode === "account") {
    await removeRecoveryTokens(db, owner);
    for (const table of [
      "recovery_email_verifications",
      "account_recovery",
      "email_auth",
      "oauth_auth",
      "authed_sellers",
      "mcp_request_proofs",
    ])
      await db.query(`DELETE FROM ${table} WHERE pubkey=$1`, [owner]);
    if (await exists(db, "oauth_login_handoffs"))
      await db.query(
        "DELETE FROM oauth_login_handoffs WHERE payload->>'pubkey'=$1",
        [owner]
      );
    await db.query(
      "UPDATE mcp_api_keys SET is_active=false,encrypted_nsec=NULL,name='Deleted account' WHERE pubkey=$1",
      [owner]
    );
    for (const table of [
      "mobile_push_devices",
      "mobile_notification_challenges",
    ])
      await db.query(`DELETE FROM ${table} WHERE seller_pubkey=$1`, [owner]);
    await db.query(
      "DELETE FROM mobile_notification_activity WHERE recipient_pubkey=$1",
      [owner]
    );
    await db.query(
      `INSERT INTO pro_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE
      SET value=GREATEST(CASE WHEN pro_settings.value ~ '^[0-9]+$' THEN pro_settings.value::bigint ELSE 0 END,EXCLUDED.value::bigint)::text`,
      [`assistant_session_revoked_before:${owner}`, String(Date.now())]
    );
    await db.query(
      "UPDATE pro_memberships SET status='hidden' WHERE pubkey=$1",
      [owner]
    );
  }
}
export async function executeDeletion(
  db: PoolClient,
  owner: string,
  id: string,
  signedEvents: unknown,
  confirmed: unknown
) {
  const row = await getRequest(db, owner, id, true);
  if (row.receipt.status !== "prepared")
    return { ...row.receipt, signedEvents: row.signed_events };
  if (confirmed !== true)
    throw new DeletionError("Explicit deletion confirmation is required.");
  if (Date.now() - new Date(row.created_at).getTime() > 30 * 60 * 1000)
    throw new DeletionError(
      "Preview expired. Start a new deletion request.",
      409
    );
  if (row.receipt.blockers.length)
    throw new DeletionError(row.receipt.blockers.join(" "), 409);
  if (row.scope.mode === "account") {
    const current = await obligations(db, owner);
    if (current.length) throw new DeletionError(current.join(" "), 409);
  }
  if (
    !Array.isArray(signedEvents) ||
    signedEvents.length !== row.receipt.templates.length
  )
    throw new DeletionError(
      "Sign every deletion request before deleting local data."
    );
  for (let i = 0; i < signedEvents.length; i++) {
    const event = signedEvents[i] as Event;
    const expected = row.receipt.templates[i]!;
    if (
      !event ||
      !verifyEvent(event) ||
      event.pubkey !== owner ||
      event.kind !== expected.kind ||
      event.content !== expected.content ||
      event.created_at !== expected.created_at ||
      JSON.stringify(event.tags) !== JSON.stringify(expected.tags)
    )
      throw new DeletionError(
        "Invalid or substituted Nostr deletion event.",
        401
      );
  }
  await removeOwned(db, owner, row.scope, Number(row.cutoff), row.targets);
  const receipt: DeletionReceipt = {
    ...row.receipt,
    status: row.receipt.templates.length ? "local_removed" : "completed",
  };
  await db.query(
    `UPDATE privacy_deletion_requests SET receipt=$3,signed_events=$4,updated_at=now() WHERE id=$1 AND owner_pubkey=$2`,
    [id, owner, JSON.stringify(receipt), JSON.stringify(signedEvents)]
  );
  return { ...receipt, signedEvents };
}
export async function processDeletionOperation(
  pool: Pool,
  owner: string,
  body: Record<string, unknown>
) {
  if (
    !/^[a-f0-9]{64}$/.test(owner) ||
    typeof body.requestId !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      body.requestId
    )
  )
    throw new DeletionError("Invalid deletion request ID.");
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1,729001))",
      [owner]
    );
    let result;
    switch (body.operation) {
      case "prepare":
        result = await prepareDeletion(
          db,
          owner,
          body.requestId,
          body,
          body.relays
        );
        break;
      case "execute":
        result = await executeDeletion(
          db,
          owner,
          body.requestId,
          body.signedEvents,
          body.confirmed
        );
        break;
      case "status": {
        const row = await getRequest(db, owner, body.requestId);
        result = { ...row.receipt, signedEvents: row.signed_events };
        break;
      }
      case "relay-status": {
        const row = await getRequest(db, owner, body.requestId, true);
        if (row.receipt.status === "prepared")
          throw new DeletionError(
            "Local deletion has not been confirmed.",
            409
          );
        if (
          !Array.isArray(body.results) ||
          body.results.length !== row.receipt.relays.length
        )
          throw new DeletionError("Report each relay result.");
        const results = body.results as DeletionRelayResult[];
        const expectedCount = row.signed_events.length;
        const eventIds = new Set(row.signed_events.map((event) => event.id));
        if (
          new Set(results.map((r) => r.relay)).size !== results.length ||
          results.some(
            (r) =>
              !row.receipt.relays.includes(r.relay) ||
              !Number.isInteger(r.accepted) ||
              !Number.isInteger(r.failed) ||
              !Number.isInteger(r.pending ?? 0) ||
              (r.pending ?? 0) < 0 ||
              r.accepted < 0 ||
              r.failed < 0 ||
              r.accepted + r.failed + (r.pending ?? 0) !== expectedCount ||
              (r.acceptedEventIds !== undefined &&
                (!Array.isArray(r.acceptedEventIds) ||
                  new Set(r.acceptedEventIds).size !== r.accepted ||
                  r.acceptedEventIds.length !== r.accepted ||
                  r.acceptedEventIds.some((eventId) => !eventIds.has(eventId))))
          )
        )
          throw new DeletionError("Invalid relay results.");
        const receipt = {
          ...row.receipt,
          relayResults: results,
          status: results.some((r) => r.failed > 0 || (r.pending ?? 0) > 0)
            ? "partial"
            : "completed",
        };
        await db.query(
          "UPDATE privacy_deletion_requests SET receipt=$3,updated_at=now() WHERE id=$1 AND owner_pubkey=$2",
          [row.id, owner, JSON.stringify(receipt)]
        );
        result = { ...receipt, signedEvents: row.signed_events };
        break;
      }
      default:
        throw new DeletionError("Unknown deletion operation.");
    }
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
