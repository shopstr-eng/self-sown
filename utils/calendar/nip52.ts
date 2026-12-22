import type { EventTemplate, Event } from "nostr-tools";
import type { Slot } from "./model";
export function calendarEvent(s: Slot, created_at: number): EventTemplate {
  const dated = s.start.length === 10;
  const tags = [
    ["d", `ss-${s.key}`],
    ["title", s.title],
    ["start", dated ? s.start : String(s.from)],
    ["end", dated ? s.end : String(s.to)],
  ];
  if (!dated) {
    tags.push(["start_tzid", s.zone], ["end_tzid", s.zone]);
    for (let day = Math.floor(s.from / 86400); day * 86400 < s.to; day++)
      tags.push(["D", String(day)]);
  }
  if (s.location) tags.push(["location", s.location]);
  if (s.image) tags.push(["image", s.image]);
  for (const l of s.links) tags.push(["r", l.url, l.label]);
  return {
    kind: dated ? 31922 : 31923,
    content: s.description,
    tags,
    created_at,
  };
}
export function parseCalendar(e: EventTemplate) {
  const all = (name: string) =>
    e.tags.filter((t) => t[0] === name).map((t) => t[1] || "");
  const get = (name: string) => all(name)[0];
  const id = get("d"),
    title = get("title") || get("name"),
    start = get("start"),
    end = get("end"),
    references = all("a"),
    status = get("status");
  if (!id) return null;
  if (e.kind === 31925)
    return references.length &&
      ["accepted", "tentative", "declined"].includes(status || "")
      ? { id, references, status }
      : null;
  if (!title) return null;
  if (e.kind === 31924) return { title, id, references };
  if (!start || ![31922, 31923].includes(e.kind)) return null;
  if (
    e.kind === 31923
      ? !/^\d+$/.test(start) ||
        !get("D") ||
        (end !== undefined && !(+end > +start))
      : !/^\d{4}-\d\d-\d\d$/.test(start) || (end !== undefined && end <= start)
  )
    return null;
  return {
    id,
    title,
    start,
    end,
    zone: get("start_tzid"),
    links: all("r"),
    locations: all("location"),
    description: e.content,
    image: get("image"),
    references,
  };
}
export function rsvp(
  slot: Slot,
  seller: string,
  status: string,
  id: string
): EventTemplate {
  return {
    kind: 31925,
    created_at: Math.floor(Date.now() / 1000),
    content: "",
    tags: [
      ["d", id],
      [
        "a",
        `${slot.start.length === 10 ? 31922 : 31923}:${seller}:ss-${slot.key}`,
      ],
      ["status", status],
      ["p", seller],
    ],
  };
}
export function pendingEvents(
  seller: string,
  slots: Slot[],
  cache: Record<string, Event>,
  now: number
) {
  const wanted = slots.map((s) => calendarEvent(s, now));
  const address = (e: EventTemplate) => `${e.kind}:${seller}:${e.tags[0]![1]}`;
  const refs = wanted.map((e) => ["a", address(e)]);
  if (refs.length)
    wanted.push({
      kind: 31924,
      created_at: now,
      content: "",
      tags: [["d", "self-sown"], ["title", "Upcoming events"], ...refs],
    });
  const pending = wanted.filter((e) => {
    const old = cache[address(e)];
    if (!old) return true;
    e.created_at = Math.max(now, old.created_at + 1);
    return (
      old.content !== e.content ||
      JSON.stringify(old.tags) !== JSON.stringify(e.tags)
    );
  });
  const remove = Object.keys(cache).filter(
    (a) => !wanted.some((e) => address(e) === a)
  );
  if (remove.length)
    pending.unshift({
      kind: 5,
      created_at: Math.max(now, ...remove.map((a) => cache[a]!.created_at + 1)),
      content: "",
      tags: remove.flatMap((a) => [
        ["a", a],
        ["k", a.split(":")[0]!],
      ]),
    });
  return pending;
}
