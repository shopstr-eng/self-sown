import { randomInt, createHash } from "node:crypto";
import { getUncachableSendGridClient } from "../email/sendgrid-client";
import { checkRateLimit } from "../rate-limit";
import { getDbPool } from "../db/db-service";
import { requireValue, type Booking } from "./model";
export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export function channels() {
  return {
    email: Boolean(process.env.REPLIT_CONNECTORS_HOSTNAME),
    sms: Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_FROM
    ),
  };
}
export async function deliver(
  to: string,
  text: string,
  opts?: { verification?: boolean }
) {
  if (to.startsWith("+")) {
    const sms = await import("../sms/sms-service");
    if (
      opts?.verification
        ? await sms.phoneHasCarrierStop(to)
        : await sms.userOrPhoneOptedOut(null, to)
    )
      return false;
    const {
      TWILIO_ACCOUNT_SID: sid,
      TWILIO_AUTH_TOKEN: auth,
      TWILIO_FROM: from,
    } = process.env;
    if (!sid || !auth || !from) return false;
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: `Basic ${Buffer.from(`${sid}:${auth}`).toString("base64")}`,
        },
        body: new URLSearchParams({
          From: from,
          To: to,
          Body: text + " Reply STOP to opt out.",
        }),
      }
    );
    return response.ok;
  }
  const { client, fromEmail } = await getUncachableSendGridClient();
  await client.send({
    from: fromEmail,
    to,
    subject: "Self-sown booking",
    text,
    trackingSettings: {
      clickTracking: { enable: false },
      openTracking: { enable: false },
    },
  });
  return true;
}
export async function challenge(to: string, id: string) {
  requireValue(
    (
      await checkRateLimit("calendar-contact", hash(to.toLowerCase()), {
        limit: 3,
        windowMs: 3600000,
      })
    ).ok &&
      (
        await checkRateLimit("calendar-global", "otp", {
          limit: 100,
          windowMs: 3600000,
        })
      ).ok,
    "Too many requests. Try later."
  );
  const code = String(randomInt(10000000, 100000000));
  const pool = getDbPool();
  await pool.query("DELETE FROM booking_codes WHERE expires<$1", [Date.now()]);
  await pool.query(
    "INSERT INTO booking_codes VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET digest=excluded.digest,expires=excluded.expires",
    [id, hash(id + code), Date.now() + 600000]
  );
  requireValue(
    await deliver(
      to,
      `Self-sown booking verification code: ${code}. Valid for 10 minutes. Do not share.`,
      { verification: true }
    ).catch(() => false),
    "Could not send code. Check the contact or book without reminders."
  );
  return { sent: true };
}
export const due = (b: Booking) =>
  b.cancelled || !b.offsets.length
    ? null
    : (b.retry ?? b.from - Math.max(...b.offsets) * 60);
export async function notify(b: Booking, now: number, send = deliver) {
  if ((due(b) ?? Infinity) > now) return;
  if (now >= b.from) {
    b.offsets = [];
    return;
  }
  const ok = await send(
    b.contact,
    `Self-sown reminder: ${b.title} starts ${new Date(b.from * 1000).toUTCString()}. Use your private booking link to change or stop reminders.`
  ).catch(() => false);
  if (!ok && (b.attempts ?? 0) < 4) {
    b.attempts = (b.attempts ?? 0) + 1;
    b.retry = now + 60 * b.attempts;
    return;
  }
  b.retry = undefined;
  b.attempts = 0;
  b.offsets = b.offsets.filter((n) => b.from - n * 60 > now);
}
