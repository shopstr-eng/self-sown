import { z } from "zod";
import { parseDate, parseDateTime, toZoned } from "@internationalized/date";
import type { EventTemplate } from "nostr-tools";
export class CalendarError extends Error {}
export function requireValue(value: unknown, message: string): asserts value {
  if (!value) throw new CalendarError(message);
}
const day = z.iso.date(),
  wall = z.union([
    day,
    z.iso
      .datetime({ local: true, precision: -1 })
      .refine((v) => v.length === 16),
  ]);
const url = z.url({ protocol: /^https?$/ }).max(1500);
const zone = z
  .string()
  .max(80)
  .refine((v) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: v });
      return !!v;
    } catch {
      return false;
    }
  });
const info = z.object({
  title: z.string().trim().min(1).max(140),
  description: z.string().max(3000).default(""),
  image: z.union([url, z.literal("")]).default(""),
  location: z.string().max(300).default(""),
  links: z
    .array(z.object({ label: z.string().min(1).max(80), url }))
    .max(8)
    .default([]),
  start: wall,
  end: wall,
  zone,
  capacity: z.int().min(0).max(500).default(0),
  questions: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(140),
        required: z.boolean(),
      })
    )
    .max(15)
    .default([]),
});
export const seriesSchema = info.extend({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/),
  repeat: z
    .enum(["once", "daily", "weekly", "monthly", "yearly"])
    .default("once"),
  interval: z.int().min(1).max(100).default(1),
  count: z.int().min(0).max(5000).default(0),
  until: z.union([day, z.literal("")]).default(""),
  blocked: z.array(day).max(500).default([]),
  exceptions: z
    .record(z.string().regex(/^\d{1,5}$/), info.nullable())
    .default({}),
});
export const designSchema = z.object({
  heading: z.string().max(100).default("Upcoming events"),
  layout: z.enum(["agenda", "cards", "calendar"]).default("agenda"),
  color: z
    .string()
    .regex(/^#[a-fA-F0-9]{6}$/)
    .default("#23543c"),
  filter: z.string().max(80).default(""),
  enabled: z.boolean().default(true),
});
export type Series = z.infer<typeof seriesSchema>;
export type Design = z.infer<typeof designSchema>;
export type Slot = z.infer<typeof info> & {
  key: string;
  from: number;
  to: number;
  available: number;
};
export type Booking = {
  id: string;
  hash: string;
  key: string;
  from: number;
  to: number;
  start: string;
  end: string;
  title: string;
  contact: string;
  answers: { label: string; value: string }[];
  offsets: number[];
  cancelled: boolean;
  retry?: number;
  attempts?: number;
};
export type PublicCalendar = {
  slots: Slot[];
  design: Design;
  sms: boolean;
  email: boolean;
};
export type OwnerCalendar = PublicCalendar & {
  series: Series[];
  version: number;
  bookings: Omit<Booking, "hash">[];
  pending: EventTemplate[];
};
export type Call = (
  action: string,
  data?: Record<string, unknown>
) => Promise<any>;
export function times(start: string, end: string, zone: string) {
  requireValue(
    start.length === end.length && end > start,
    "End must follow start (all-day checkout is exclusive)."
  );
  const instant = (s: string) =>
    toZoned(
      parseDateTime(s.length === 10 ? s + "T00:00" : s),
      zone,
      "compatible"
    )
      .toDate()
      .getTime() / 1000;
  const from = instant(start),
    to = instant(end);
  requireValue(
    to > from && to - from <= 367 * 86400,
    "Invalid duration or daylight saving gap."
  );
  return { from, to };
}
export function expand(s: Series, now = Date.now() / 1000) {
  const cutoff = new Date((now - 86400) * 1000).toISOString().slice(0, 10);
  const base = info.parse(s);
  const slots: Slot[] = [];
  const first = parseDate(s.start.slice(0, 10)),
    last = parseDate(s.end.slice(0, 10));
  times(s.start, s.end, s.zone);
  requireValue(
    first.year >= 2000 && first.year <= 2200,
    "Use a start year between 2000 and 2200."
  );
  const days = last.compare(first),
    blocked = s.blocked.map((d) => parseDate(d).toString());
  let seen = 0;
  const unit = {
    once: "days",
    daily: "days",
    weekly: "weeks",
    monthly: "months",
    yearly: "years",
  }[s.repeat];
  for (
    let i = 0;
    i < 20000 && seen < (s.repeat === "once" ? 1 : s.count || 20000);
    i++
  ) {
    const date = first.add({ [unit]: i * s.interval });
    if (date.year >= 9999) break;
    if ((unit === "months" || unit === "years") && first.day !== date.day)
      continue;
    const iso = date.toString();
    if (s.until && iso > s.until) break;
    seen++;
    const override = s.exceptions[i];
    if (override === null) continue;
    const finish = date.add({ days }).toString() + s.end.slice(10);
    if (!override && finish.slice(0, 10) < cutoff) continue;
    const data = override ?? {
      ...base,
      start: iso + s.start.slice(10),
      end: finish,
    };
    const { start, end, zone } = data;
    if (
      blocked.some(
        (d) =>
          d >= start.slice(0, 10) &&
          (d < end.slice(0, 10) ||
            (d === end.slice(0, 10) && end.slice(11) > "00:00"))
      )
    )
      continue;
    const { from, to } = times(start, end, zone);
    if (to <= now) continue;
    slots.push({
      ...data,
      from,
      to,
      key: `${s.id}.${i}`,
      available: data.capacity,
    });
    if (slots.length >= 32) break;
  }
  return slots;
}
// Capacity is shared across overlapping slots of the same offering. Endpoints are exclusive.
export function remaining(slot: Slot, bookings: Booking[]) {
  const edges = bookings
    .filter(
      (b) =>
        !b.cancelled &&
        b.key.split(".")[0] === slot.key.split(".")[0] &&
        b.from < slot.to &&
        slot.from < b.to
    )
    .flatMap(
      (b) =>
        [
          [b.from, 1],
          [b.to, -1],
        ] as const
    )
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let n = 0,
    peak = 0;
  for (const [, delta] of edges) peak = Math.max(peak, (n += delta));
  return Math.max(0, slot.capacity - peak);
}
