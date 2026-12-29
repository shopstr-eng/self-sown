// Self-sown's own order alert texts (Twilio). Off unless SMS_ALERTS_ENABLED is
// "true", which should only be set once carrier registration is approved.
//
// Texts carry fixed wording plus, at most, a buyer or shop name that passes
// smsSafeName. Order routes are unauthenticated, so they may only
// text numbers that were verified (sellers) or were opted in for that order.

import { createHash, randomInt, timingSafeEqual } from "crypto";
import {
  BUYER_SMS_CONSENT,
  SELLER_SMS_CONSENT,
  SMS_CONSENT,
} from "@self-sown/domain";
import { getDbPool } from "@/utils/db/db-service";
import { sendTwilioSms } from "@/utils/sms/twilio-client";

const SITE = "https://self-sown.com";
const CODE_MINUTES = 10;
const MAX_CODE_ATTEMPTS = 5;
const DAILY_CAP = { verify: 3, order: 20, update: 5 } as const;
const GLOBAL_DAILY_CAP = 1000;

type SmsKind = keyof typeof DAILY_CAP;

/**
 * A name that is safe to put in a text, or null. Names are typed by the public,
 * so anything that could form a link or phone number is left out entirely.
 */
export function smsSafeName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFKC").replace(/\s+/g, " ").trim();
  const plain =
    /^[\p{L}\p{M}\p{N} '’&.,-]+$/u.test(name) &&
    !/\.(?! |$)/.test(name) && // a dot inside a word reads as a link
    (name.match(/\p{N}/gu)?.length ?? 0) <= 4;
  return plain && name.length <= 40 ? name : null;
}

export function smsAlertsEnabled(): boolean {
  return process.env.SMS_ALERTS_ENABLED === "true";
}

/**
 * Sends one text, at most once per dedupeKey, within daily per-number and
 * overall caps. Returns false when skipped or rejected.
 */
export async function sendSms(
  kind: SmsKind,
  dedupeKey: string,
  phone: string,
  body: string
): Promise<boolean> {
  if (!smsAlertsEnabled()) return false;
  const client = await getDbPool().connect();
  let id: number | undefined;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('sms-send'))");
    if (kind === "update") {
      const optOut = await client.query(
        "SELECT 1 FROM sms_buyer_opt_outs WHERE phone = $1",
        [phone]
      );
      if (optOut.rowCount) {
        await client.query("COMMIT");
        return false;
      }
    }
    await client.query(
      "DELETE FROM sms_messages WHERE created_at < now() - interval '30 days'"
    );
    const counts = await client.query(
      `SELECT COUNT(*) FILTER (WHERE phone = $1 AND kind = $2)::int AS mine,
              COUNT(*)::int AS total
         FROM sms_messages WHERE created_at > now() - interval '1 day'`,
      [phone, kind]
    );
    if (
      counts.rows[0].mine < DAILY_CAP[kind] &&
      counts.rows[0].total < GLOBAL_DAILY_CAP
    ) {
      const claim = await client.query(
        `INSERT INTO sms_messages (dedupe_key, phone, kind)
         VALUES ($1, $2, $3) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
        [dedupeKey, phone, kind]
      );
      id = claim.rows[0]?.id;
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  if (id === undefined) return false;

  const result = await sendTwilioSms(phone, body);
  await getDbPool().query(
    `UPDATE sms_messages SET status = $2, twilio_sid = $3, error_code = $4
      WHERE id = $1`,
    [
      id,
      result.ok ? "sent" : "failed",
      result.ok ? result.sid : null,
      result.ok ? null : result.errorCode,
    ]
  );
  // Twilio handles STOP and reports 21610 on the next send. Keep buyer
  // suppression separate from sellers' alert settings.
  if (!result.ok && result.errorCode === 21610) {
    if (kind === "update") {
      await getDbPool().query(
        `INSERT INTO sms_buyer_opt_outs (phone)
         VALUES ($1) ON CONFLICT (phone) DO NOTHING`,
        [phone]
      );
    } else {
      await getDbPool().query(
        "UPDATE sms_seller_alerts SET enabled = FALSE WHERE phone = $1",
        [phone]
      );
    }
  }
  return result.ok;
}

const hashCode = (pubkey: string, code: string) =>
  createHash("sha256").update(`${pubkey}:${code}`).digest("hex");

export async function getSellerAlerts(pubkey: string) {
  const result = await getDbPool().query(
    "SELECT phone, enabled, pending_phone FROM sms_seller_alerts WHERE pubkey = $1",
    [pubkey]
  );
  return {
    phone: (result.rows[0]?.phone as string | undefined) ?? null,
    pendingPhone: (result.rows[0]?.pending_phone as string | undefined) ?? null,
    enabled: Boolean(result.rows[0]?.enabled),
  };
}

async function recordConsentEvent(input: {
  pubkey?: string | null;
  phone?: string | null;
  orderId?: string | null;
  optedIn: boolean;
  consentText: string;
  source: string;
}) {
  await getDbPool().query(
    `INSERT INTO sms_consent_events
       (pubkey, phone, order_id, opted_in, consent_text, source)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (order_id) DO NOTHING`,
    [
      input.pubkey ?? null,
      input.phone ?? null,
      input.orderId ?? null,
      input.optedIn,
      input.consentText,
      input.source,
    ]
  );
}

export async function pruneSmsConsentRecords() {
  await getDbPool().query(
    `DELETE FROM sms_order_consents WHERE created_at < now() - interval '180 days'`
  );
  await getDbPool().query(
    `DELETE FROM sms_phone_consents
      WHERE opted_in = TRUE AND updated_at < now() - interval '180 days'`
  );
  await getDbPool().query(
    `DELETE FROM sms_consent_events WHERE created_at < now() - interval '2 years'`
  );
}

const SMS_PRUNE_INTERVAL_MS = 60 * 60 * 1000;
let lastSmsPruneAt = 0;

export function pruneSmsConsentRecordsThrottled(): void {
  const now = Date.now();
  if (now - lastSmsPruneAt < SMS_PRUNE_INTERVAL_MS) return;
  lastSmsPruneAt = now;
  void pruneSmsConsentRecords().catch((error) => {
    console.warn("pruneSmsConsentRecords failed:", error);
  });
}

async function phonesForUser(pubkey: string): Promise<string[]> {
  const result = await getDbPool().query(
    `SELECT phone FROM sms_user_consents WHERE pubkey = $1 AND phone IS NOT NULL
     UNION
     SELECT phone FROM sms_seller_alerts WHERE pubkey = $1 AND phone IS NOT NULL
     UNION
     SELECT phone FROM sms_order_consents WHERE buyer_pubkey = $1`,
    [pubkey]
  );
  return result.rows
    .map((row) => row.phone as string)
    .filter((phone) => Boolean(phone));
}

async function setPhoneConsent(
  phone: string,
  optedIn: boolean,
  consentText: string,
  source: string
) {
  await getDbPool().query(
    `INSERT INTO sms_phone_consents
       (phone, opted_in, consent_text, source, consented_at, updated_at)
     VALUES ($1, $2, $3, $4, CASE WHEN $2 THEN now() ELSE NULL END, now())
     ON CONFLICT (phone) DO UPDATE SET
       opted_in = EXCLUDED.opted_in,
       consent_text = EXCLUDED.consent_text,
       source = EXCLUDED.source,
       consented_at = CASE
         WHEN EXCLUDED.opted_in THEN now()
         ELSE sms_phone_consents.consented_at
       END,
       updated_at = now()`,
    [phone, optedIn, consentText, source]
  );
}

export async function userOrPhoneOptedOut(
  pubkey?: string | null,
  phone?: string | null
): Promise<boolean> {
  pruneSmsConsentRecordsThrottled();
  if (phone) {
    const buyerOut = await getDbPool().query(
      "SELECT 1 FROM sms_buyer_opt_outs WHERE phone = $1",
      [phone]
    );
    if (buyerOut.rowCount) return true;
  }
  const phoneConsent = phone
    ? (
        await getDbPool().query(
          "SELECT opted_in FROM sms_phone_consents WHERE phone = $1",
          [phone]
        )
      ).rows[0]
    : null;
  if (phoneConsent && phoneConsent.opted_in === false) return true;
  if (pubkey) {
    const account = await getAccountSmsConsent(pubkey);
    if (account.updatedAt && !account.optedIn) return true;
  }
  return false;
}

export async function phoneHasCarrierStop(phone: string): Promise<boolean> {
  const buyerOut = await getDbPool().query(
    "SELECT 1 FROM sms_buyer_opt_outs WHERE phone = $1",
    [phone]
  );
  return Boolean(buyerOut.rowCount);
}

/** Texts a one-time code. The number only becomes active once confirmed. */
export async function startSellerVerification(
  pubkey: string,
  phone: string
): Promise<boolean> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await getDbPool().query(
    `INSERT INTO sms_seller_alerts
       (pubkey, pending_phone, code_hash, code_expires_at, code_attempts)
     VALUES ($1, $2, $3, now() + make_interval(mins => $4), 0)
     ON CONFLICT (pubkey) DO UPDATE SET pending_phone = $2, code_hash = $3,
       code_expires_at = EXCLUDED.code_expires_at, code_attempts = 0`,
    [pubkey, phone, hashCode(pubkey, code), CODE_MINUTES]
  );
  return sendSms(
    "verify",
    `verify:${pubkey}:${hashCode(pubkey, code)}:${Date.now()}`,
    phone,
    `Self-sown: your code is ${code}. It expires in ${CODE_MINUTES} minutes.`
  );
}

export async function confirmSellerVerification(
  pubkey: string,
  code: string,
  source = "/settings/stall"
): Promise<boolean> {
  // Count the attempt first so parallel guesses can't exceed the limit.
  const attempt = await getDbPool().query(
    `UPDATE sms_seller_alerts SET code_attempts = code_attempts + 1
      WHERE pubkey = $1 AND code_hash IS NOT NULL
        AND code_expires_at > now() AND code_attempts < $2
      RETURNING code_hash`,
    [pubkey, MAX_CODE_ATTEMPTS]
  );
  const expected = attempt.rows[0]?.code_hash as string | undefined;
  if (
    !expected ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(hashCode(pubkey, code)))
  ) {
    return false;
  }
  await getDbPool().query(
    `UPDATE sms_seller_alerts SET phone = pending_phone, enabled = TRUE,
       consent_text = $2, consented_at = now(), pending_phone = NULL,
       code_hash = NULL, code_expires_at = NULL
     WHERE pubkey = $1`,
    [pubkey, SELLER_SMS_CONSENT]
  );
  const verified = await getSellerAlerts(pubkey);
  await saveUserSmsConsent(pubkey, {
    optedIn: true,
    phone: verified.phone,
    source,
    consentText: SELLER_SMS_CONSENT,
  });
  if (verified.phone) {
    await getDbPool().query("DELETE FROM sms_buyer_opt_outs WHERE phone = $1", [
      verified.phone,
    ]);
  }
  return true;
}

export async function disableSellerAlerts(pubkey: string): Promise<void> {
  await getDbPool().query(
    `UPDATE sms_seller_alerts SET enabled = FALSE, phone = NULL,
       pending_phone = NULL, code_hash = NULL, code_expires_at = NULL
     WHERE pubkey = $1`,
    [pubkey]
  );
}

export async function getAccountSmsConsent(pubkey: string) {
  const result = await getDbPool().query(
    `SELECT opted_in, phone, consent_text, source, consented_at, updated_at
       FROM sms_user_consents WHERE pubkey = $1`,
    [pubkey]
  );
  const row = result.rows[0];
  return {
    optedIn: Boolean(row?.opted_in),
    phone: (row?.phone as string | undefined) ?? null,
    consentText: (row?.consent_text as string | undefined) ?? null,
    source: (row?.source as string | undefined) ?? null,
    consentedAt: row?.consented_at
      ? new Date(row.consented_at as string).toISOString()
      : null,
    updatedAt: row?.updated_at
      ? new Date(row.updated_at as string).toISOString()
      : null,
  };
}

export async function getUserSmsConsent(pubkey: string) {
  pruneSmsConsentRecordsThrottled();
  const account = await getAccountSmsConsent(pubkey);
  if (account.updatedAt) return { ...account, orderOnly: false };
  const order = await getDbPool().query(
    `SELECT phone, consent_text, source, created_at
       FROM sms_order_consents WHERE buyer_pubkey = $1
       ORDER BY created_at DESC LIMIT 1`,
    [pubkey]
  );
  const legacy = order.rows[0];
  return {
    optedIn: false,
    orderOnly: Boolean(legacy),
    phone: (legacy?.phone as string | undefined) ?? null,
    consentText: (legacy?.consent_text as string | undefined) ?? null,
    source: (legacy?.source as string | undefined) ?? null,
    consentedAt: legacy?.created_at
      ? new Date(legacy.created_at as string).toISOString()
      : null,
    updatedAt: null,
  };
}

export async function saveUserSmsConsent(
  pubkey: string,
  input: {
    optedIn: boolean;
    phone: string | null;
    source: string;
    consentText?: string;
  }
): Promise<void> {
  const previous = await getAccountSmsConsent(pubkey);
  const knownPhones = await phonesForUser(pubkey);
  const phone = input.phone ?? previous.phone ?? knownPhones[0] ?? null;
  const consentText = input.consentText ?? SMS_CONSENT;
  await getDbPool().query(
    `INSERT INTO sms_user_consents
       (pubkey, opted_in, phone, consent_text, source, consented_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $2 THEN now() ELSE NULL END, now())
     ON CONFLICT (pubkey) DO UPDATE SET
       opted_in = EXCLUDED.opted_in,
       phone = COALESCE(EXCLUDED.phone, sms_user_consents.phone),
       consent_text = EXCLUDED.consent_text,
       source = EXCLUDED.source,
       consented_at = CASE
         WHEN EXCLUDED.opted_in THEN now()
         ELSE sms_user_consents.consented_at
       END,
       updated_at = now()`,
    [pubkey, input.optedIn, phone, consentText, input.source]
  );
  await recordConsentEvent({
    pubkey,
    phone,
    optedIn: input.optedIn,
    consentText,
    source: input.source,
  });
  const phones = [
    ...new Set([phone, ...knownPhones].filter(Boolean)),
  ] as string[];
  if (!input.optedIn) {
    await disableSellerAlerts(pubkey);
    for (const number of phones) {
      await setPhoneConsent(number, false, consentText, input.source);
    }
  } else if (phone) {
    await setPhoneConsent(phone, true, consentText, input.source);
  }
}

const STOP_WORDS = new Set([
  "STOP",
  "STOPALL",
  "UNSUBSCRIBE",
  "CANCEL",
  "END",
  "QUIT",
  "REVOKE",
  "OPTOUT",
]);
const START_WORDS = new Set(["START", "UNSTOP", "YES"]);

export async function recordCarrierSmsKeyword(
  phone: string,
  body: string,
  optOutType?: string
): Promise<"stop" | "start" | "help" | "ignore"> {
  const keyword = (optOutType || body).trim().toUpperCase();
  if (STOP_WORDS.has(keyword) || keyword === "STOP") {
    await getDbPool().query(
      `INSERT INTO sms_buyer_opt_outs (phone)
       VALUES ($1) ON CONFLICT (phone) DO NOTHING`,
      [phone]
    );
    await recordConsentEvent({
      phone,
      optedIn: false,
      consentText: SMS_CONSENT,
      source: "twilio-stop",
    });
    return "stop";
  }
  if (START_WORDS.has(keyword)) {
    await getDbPool().query("DELETE FROM sms_buyer_opt_outs WHERE phone = $1", [
      phone,
    ]);
    return "start";
  }
  if (keyword === "HELP" || keyword === "INFO") return "help";
  return "ignore";
}

/** Restores phone consent after the number itself was verified. */
export async function saveVerifiedPhoneSmsConsent(
  phone: string,
  source: string,
  consentText = SMS_CONSENT
): Promise<void> {
  await setPhoneConsent(phone, true, consentText, source);
  await recordConsentEvent({
    phone,
    optedIn: true,
    consentText,
    source,
  });
}

/** Saves a seller's unverified opt-in without enabling texts. */
export async function savePendingSellerConsent(
  pubkey: string,
  phone: string,
  source: string
): Promise<void> {
  await getDbPool().query(
    `INSERT INTO sms_seller_alerts (pubkey, pending_phone, enabled)
     VALUES ($1, $2, FALSE)
     ON CONFLICT (pubkey) DO UPDATE SET pending_phone = EXCLUDED.pending_phone`,
    [pubkey, phone]
  );
  await saveUserSmsConsent(pubkey, {
    optedIn: true,
    phone,
    source,
    consentText: SELLER_SMS_CONSENT,
  });
}

/** Never throws: a text must not break the order it describes. */
export async function alertSellerOfNewOrder(
  sellerPubkey: string,
  orderId: string,
  buyerName?: string,
  shopName?: string
): Promise<void> {
  if (!smsAlertsEnabled()) return;
  try {
    const { phone, enabled } = await getSellerAlerts(sellerPubkey);
    if (!phone || !enabled) return;
    if (await userOrPhoneOptedOut(sellerPubkey, phone)) return;
    const name = smsSafeName(buyerName);
    const shop = smsSafeName(shopName);
    await sendSms(
      "order",
      `order:${sellerPubkey}:${orderId}`,
      phone,
      `Self-sown: ${shop ?? "you"} ${shop ? "has" : "have"} a new order${name ? ` from ${name}` : ""}. View it at ${SITE}/orders. Reply STOP to opt out.`
    );
  } catch (error) {
    console.error("New order text failed:", error);
  }
}

/**
 * Guest opt-in record only. sms_phone_consents is not a send source.
 * An unverified call cannot flip an existing opt-out back to opted in.
 */
export async function savePhoneSmsConsent(
  phone: string,
  source: string,
  consentText = SMS_CONSENT
): Promise<boolean> {
  await pruneSmsConsentRecords();
  const existing = await getDbPool().query(
    "SELECT opted_in FROM sms_phone_consents WHERE phone = $1",
    [phone]
  );
  if (existing.rows[0] && existing.rows[0].opted_in === false) return false;
  const buyerOut = await getDbPool().query(
    "SELECT 1 FROM sms_buyer_opt_outs WHERE phone = $1",
    [phone]
  );
  if (buyerOut.rowCount) return false;
  await getDbPool().query(
    `INSERT INTO sms_phone_consents
       (phone, opted_in, consent_text, source, consented_at, updated_at)
     VALUES ($1, TRUE, $2, $3, now(), now())
     ON CONFLICT (phone) DO UPDATE SET
       opted_in = TRUE,
       consent_text = EXCLUDED.consent_text,
       source = EXCLUDED.source,
       consented_at = now(),
       updated_at = now()
     WHERE sms_phone_consents.opted_in = TRUE`,
    [phone, consentText, source]
  );
  await recordConsentEvent({
    phone,
    optedIn: true,
    consentText,
    source,
  });
  return true;
}

/** First consent for an order wins, so a later request can't redirect texts. */
export async function saveBuyerSmsConsent(
  orderId: string,
  phone: string,
  buyerPubkey?: string,
  source?: string
): Promise<void> {
  try {
    await pruneSmsConsentRecords();
    const inserted = await getDbPool().query(
      `INSERT INTO sms_order_consents (order_id, buyer_pubkey, phone, consent_text, source)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (order_id) DO NOTHING
       RETURNING order_id`,
      [orderId, buyerPubkey ?? null, phone, BUYER_SMS_CONSENT, source ?? null]
    );
    if (inserted.rowCount) {
      await recordConsentEvent({
        pubkey: buyerPubkey ?? null,
        phone,
        orderId,
        optedIn: true,
        consentText: BUYER_SMS_CONSENT,
        source: source || "/cart",
      });
    }
  } catch (error) {
    console.error("Saving text consent failed:", error);
  }
}

export function formatBuyerOrderUpdateText(
  updateType: string,
  shopName?: string
): string {
  const name = smsSafeName(shopName);
  const subject = `Your order${name ? ` from ${name}` : ""}`;
  const statusText: Record<string, string> = {
    confirmed: "is confirmed.",
    shipped: "has shipped.",
    shipping: "has shipped.",
    completed: "is complete.",
    canceled: "was canceled.",
  };
  const status = statusText[updateType];
  return `Self-sown: ${subject} ${status ?? "has an update."}${
    status ? "" : " Check your email or messages for details."
  } Reply STOP to opt out.`;
}

/** Never throws. At most one text per order and update type each day. */
export async function textBuyerOrderUpdate(
  orderId: string,
  updateType: string,
  shopName?: string
): Promise<void> {
  if (!smsAlertsEnabled()) return;
  try {
    const result = await getDbPool().query(
      "SELECT phone, buyer_pubkey FROM sms_order_consents WHERE order_id = $1",
      [orderId]
    );
    const phone = result.rows[0]?.phone as string | undefined;
    if (!phone) return;
    const buyerPubkey = result.rows[0]?.buyer_pubkey as string | undefined;
    if (await userOrPhoneOptedOut(buyerPubkey, phone)) return;
    const day = new Date().toISOString().slice(0, 10);
    const type = createHash("sha256").update(updateType).digest("hex");
    await sendSms(
      "update",
      `update:${orderId}:${type}:${day}`,
      phone,
      formatBuyerOrderUpdateText(updateType, shopName)
    );
  } catch (error) {
    console.error("Order update text failed:", error);
  }
}
