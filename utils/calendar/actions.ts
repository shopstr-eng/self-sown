import { assertPublicEventAllowed } from "../server/content-moderation";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  SimplePool,
  verifyEvent,
  type Event,
  type EventTemplate,
} from "nostr-tools";
import {
  CALENDAR_SMS_CONSENT,
  DEFAULT_SELLER_RELAYS,
  normalizeUsPhone,
} from "@self-sown/domain";
import { saveVerifiedPhoneSmsConsent } from "../sms/sms-service";
import { ensureTablesInitialized } from "../db/db-service";
import { checkRateLimit } from "../rate-limit";
import {
  CalendarError,
  designSchema,
  seriesSchema,
  requireValue,
  remaining,
  type Booking,
} from "./model";
import { pendingEvents, parseCalendar } from "./nip52";
import { channels, challenge, hash } from "./delivery";
import { locked, publicView, view } from "./store";
const hex = z.string().regex(/^[a-f0-9]{64}$/);
export const ownerActions = [
  "dashboard",
  "preview",
  "save",
  "publish",
  "cancelBooking",
];
const contact = z.union([
  z.email().max(254),
  z.string().regex(/^\+[1-9]\d{7,14}$/),
  z.literal(""),
]);
export const request = z
  .object({
    seller: hex,
    action: z.enum([
      "list",
      "dashboard",
      "preview",
      "save",
      "publish",
      "cancelBooking",
      "code",
      "book",
      "manage",
      "change",
      "cancel",
      "rsvp",
    ]),
    version: z.int().optional(),
    series: z.array(seriesSchema).max(25).optional(),
    design: designSchema.optional(),
    signed: z
      .array(
        z.object({
          id: hex,
          pubkey: hex,
          kind: z.int().nonnegative(),
          created_at: z.int().nonnegative(),
          content: z.string().max(10000),
          tags: z.array(z.array(z.string()).min(1)).max(2000),
          sig: z.string().regex(/^[0-9a-f]{128}$/),
        })
      )
      .max(40)
      .optional(),
    token: hex.optional(),
    contact: contact.default(""),
    consent: z.boolean().default(false),
    code: z
      .string()
      .regex(/^\d{8}$/)
      .optional(),
    key: z.string().max(80).optional(),
    from: z.int().optional(),
    id: z.string().max(80).optional(),
    answers: z.array(z.string().max(1000)).max(15).default([]),
    offsets: z.array(z.int().min(1).max(525600)).max(10).default([]),
  })
  .strict();
async function relay(events: Event[]) {
  const pool = new SimplePool();
  const urls = [...DEFAULT_SELLER_RELAYS];
  try {
    await Promise.all(
      events.map((e) => Promise.any(pool.publish(urls, e, { maxWait: 5000 })))
    );
  } catch {
    throw new CalendarError(
      "Relay unavailable. Publication pending; retry sync."
    );
  } finally {
    pool.close(urls);
  }
}
export async function act(
  raw: unknown,
  owner: string | undefined,
  source: string,
  sign?: (template: EventTemplate) => Event
) {
  const p = request.parse(raw),
    { seller, action } = p;
  if (ownerActions.includes(action))
    requireValue(owner === seller, "Seller access required.");
  requireValue(
    (
      await checkRateLimit("calendar-" + action, source, {
        limit: action === "code" ? 5 : 60,
        windowMs: 60000,
      })
    ).ok,
    "Too many requests."
  );
  await ensureTablesInitialized();
  if (action === "save" && p.series && p.design) {
    requireValue(
      JSON.stringify(raw).length <= 120000,
      "Calendar is too large. Shorten descriptions or remove old events."
    );
    // Only public copy is assessed, never answers or contact details.
    for (const item of p.series) {
      for (const v of [item, ...Object.values(item.exceptions)])
        if (v) {
          await assertPublicEventAllowed({
            kind: 31923,
            content: JSON.stringify([
              p.design.heading,
              v.title,
              v.location,
              v.description,
              v.links,
              v.questions,
            ]),
            tags: v.image ? [["image", v.image]] : [],
          }).catch(() => {
            throw new CalendarError(
              "Event could not be approved. Check public text and image or try again."
            );
          });
        }
    }
  }
  if (action === "list")
    return (
      (await publicView(seller)) ?? {
        design: designSchema.parse({ enabled: false }),
        slots: [],
        ...channels(),
      }
    );
  if (action === "rsvp") {
    const e = p.signed?.[0] as Event;
    const parsed = e && parseCalendar(e);
    const data = await publicView(seller);
    requireValue(
      e?.kind === 31925 &&
        verifyEvent(e) &&
        parsed &&
        data?.slots.some((s) =>
          parsed.references.includes(
            `${s.start.length === 10 ? 31922 : 31923}:${seller}:ss-${s.key}`
          )
        ),
      "Invalid signed RSVP."
    );
    await relay([e]);
    return { published: true };
  }
  const digest = p.token && hash(p.token),
    verification = hash(JSON.stringify([seller, digest, p.contact]));
  if (action === "code") {
    requireValue(
      digest &&
        p.contact &&
        (!p.contact.startsWith("+") || p.consent) &&
        (p.contact.startsWith("+") ? channels().sms : channels().email) &&
        (await publicView(seller))?.slots.some((s) => s.capacity),
      "Select an available calendar and, for texts, consent to verification."
    );
    return challenge(p.contact, verification);
  }
  // A rate-limit lookup can borrow a second connection. Finish it before taking the seller lock.
  if ((action === "book" || action === "change") && p.contact && p.code) {
    requireValue(
      (
        await checkRateLimit("calendar-verify", verification, {
          limit: 8,
          windowMs: 600000,
        })
      ).ok,
      "Too many verification attempts."
    );
  }
  return locked(
    seller,
    async (s, c, now) => {
      if (action === "preview") {
        requireValue(p.series && p.design, "Missing schedule.");
        return view({ ...s, series: p.series, design: p.design }, now);
      }
      if (action === "save") {
        requireValue(
          p.version === s.version && p.series && p.design,
          "Calendar changed. Reload before saving."
        );
        requireValue(
          new Set(p.series.map((x) => x.id)).size === p.series.length,
          "Duplicate event ID."
        );
        s.series = p.series;
        s.design = p.design;
        s.version++;
        const slots = view(s, now).slots;
        for (const b of s.bookings.filter((b) => !b.cancelled && b.to > now)) {
          const slot = slots.find((t) => t.key === b.key);
          requireValue(
            slot &&
              slot.from === b.from &&
              slot.to === b.to &&
              remaining(
                slot,
                s.bookings.filter((x) => x !== b)
              ) > 0,
            "Cancel affected reservations before changing their time or capacity."
          );
          b.title = slot.title;
        }
      }
      if (action === "cancelBooking") {
        const b = s.bookings.find((x) => x.id === p.id);
        requireValue(b, "Reservation not found.");
        b.cancelled = true;
        b.offsets = [];
      }
      if (ownerActions.includes(action)) {
        const data = view(s, now);
        const pending = () => pendingEvents(seller, data.slots, s.cache, now);
        if (action === "publish") {
          const batch = pending().slice(0, 40);
          const events = (sign ? batch.map(sign) : p.signed) as Event[];
          requireValue(
            events?.length === batch.length &&
              events.every(
                (e, i) =>
                  e.pubkey === seller &&
                  verifyEvent(e) &&
                  Math.abs(e.created_at - now) < 300 &&
                  e.kind === batch[i]!.kind &&
                  e.content === batch[i]!.content &&
                  JSON.stringify(e.tags) === JSON.stringify(batch[i]!.tags)
              ),
            "Publication changed. Refresh and retry."
          );
          for (const e of events) {
            if (e.kind === 5) {
              for (const [k, a] of e.tags)
                if (k === "a" && a) delete s.cache[a];
            } else {
              const a = `${e.kind}:${seller}:${e.tags[0]![1]}`;
              requireValue(
                e.created_at > (s.cache[a]?.created_at ?? 0),
                "Please retry sync."
              );
              s.cache[a] = e;
            }
          }
          await relay(events);
        }
        return {
          ...data,
          version: s.version,
          series: s.series,
          bookings: s.bookings.map(({ hash: _, ...b }) => b),
          pending: pending().slice(0, 40),
        };
      }
      requireValue(digest, "Provide a private random 32-byte token.");
      const existing = s.bookings.find((b) => b.hash === digest);
      if (action !== "book") requireValue(existing, "Reservation not found.");
      if (action === "cancel" && existing) {
        existing.cancelled = true;
        existing.offsets = [];
      }
      if ((action === "book" && !existing) || action === "change") {
        requireValue(!existing?.cancelled, "Cancelled reservation.");
        const offsets = [...new Set(p.offsets)];
        const remindersOnly = existing && !p.key;
        const slot = remindersOnly
          ? undefined
          : view(s, now).slots.find((t) => t.key === p.key);
        if (!remindersOnly)
          requireValue(
            s.design.enabled &&
              slot &&
              slot.from === p.from &&
              slot.from > now &&
              remaining(
                slot,
                s.bookings.filter((b) => b !== existing)
              ) > 0,
            "Slot unavailable. Refresh and choose another time."
          );
        const from = slot?.from ?? existing!.from;
        requireValue(
          !offsets.length ||
            (!!p.contact &&
              offsets.every((n) => from - n * 60 > now) &&
              (!p.contact.startsWith("+") || p.consent)),
          "Choose future reminders and consent to delivery."
        );
        const answers = slot
          ? slot.questions.map(({ label, required }, i) => {
              const value = p.answers[i]?.trim() || "";
              requireValue(
                !required || value,
                "Answer all required questions."
              );
              return { label, value };
            })
          : existing!.answers;
        if (p.contact && existing?.contact !== p.contact) {
          requireValue(p.code, "Verify your contact with a current code.");
          const ok = await c.query(
            "DELETE FROM booking_codes WHERE id=$1 AND digest=$2 AND expires>$3",
            [verification, hash(verification + p.code), Date.now()]
          );
          requireValue(ok.rowCount, "Verify your contact with a current code.");
        }
        const b: Booking = {
          id: existing?.id ?? randomUUID(),
          hash: digest,
          start: slot?.start ?? existing!.start,
          end: slot?.end ?? existing!.end,
          key: slot?.key ?? existing!.key,
          from,
          to: slot?.to ?? existing!.to,
          title: slot?.title ?? existing!.title,
          contact: p.contact,
          answers,
          offsets,
          cancelled: false,
        };
        if (existing)
          Object.assign(existing, b, { retry: undefined, attempts: 0 });
        else s.bookings.push(b);
        const freshlyVerified = Boolean(
          p.contact && existing?.contact !== p.contact && p.code
        );
        if (p.consent && freshlyVerified && p.contact?.startsWith("+")) {
          const smsPhone = normalizeUsPhone(p.contact) ?? p.contact;
          await saveVerifiedPhoneSmsConsent(
            smsPhone,
            "/calendar",
            CALENDAR_SMS_CONSENT
          ).catch(() => {});
        }
      }
      const booking = s.bookings.find((b) => b.hash === digest);
      requireValue(booking, "Reservation not found.");
      const { hash: _, ...safe } = booking;
      return { booking: safe };
    },
    action === "save"
  );
}
