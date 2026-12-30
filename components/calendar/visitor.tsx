import { useEffect, useState } from "react";
import type {
  Booking,
  Call,
  PublicCalendar,
  Slot,
} from "../../utils/calendar/model";
import { rsvp } from "../../utils/calendar/nip52";
import {
  Confirm,
  randomId,
  CalendarStyle,
  Zone,
  useFeedback,
  when,
} from "./common";
function day(s: Slot, zone: string) {
  return s.start.length === 10
    ? s.start
    : new Date(s.from * 1000).toLocaleDateString("sv-SE", { timeZone: zone });
}
function Month({
  days,
  selected,
  select,
}: {
  days: string[];
  selected: string;
  select: (d: string) => void;
}) {
  const months = [...new Set(days.map((d) => d.slice(0, 7)))].sort();
  const m = selected.slice(0, 7) || months[0];
  if (!m) return null;
  const first = new Date(m + "-01T00:00Z"),
    n = new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
    ).getUTCDate();
  return (
    <>
      <div className="cal-row">
        <label>
          Month
          <select
            value={m}
            onChange={(e) =>
              select(days.find((d) => d.startsWith(e.target.value))!)
            }
          >
            {months.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <button onClick={() => select("")}>All dates</button>
      </div>
      <div className="week">
        {"SMTWTFS".split("").map((d, i) => (
          <b key={i}>{d}</b>
        ))}
        {Array.from({ length: n }, (_, i) => {
          const d = m + "-" + String(i + 1).padStart(2, "0");
          return (
            <button
              key={d}
              style={{
                gridColumn: i === 0 ? first.getUTCDay() + 1 : undefined,
              }}
              aria-label={d}
              aria-pressed={selected === d}
              className={days.includes(d) ? "primary" : ""}
              disabled={!days.includes(d)}
              onClick={() => select(d)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </>
  );
}
export function EventDetails({ slot: s, zone }: { slot: Slot; zone: string }) {
  return (
    <>
      {s.image && /^https?:\/\//i.test(s.image) && (
        <img src={s.image} alt="" referrerPolicy="no-referrer" />
      )}
      <h3>{s.title}</h3>
      <strong>{when(s, zone)}</strong>
      <p>{s.location}</p>
      <p style={{ whiteSpace: "pre-line" }}>{s.description}</p>
      {s.links.map(
        (l, i) =>
          /^https?:\/\//i.test(l.url) && (
            <p key={i}>
              <a href={l.url} target="_blank" rel="noopener noreferrer">
                {l.label} ↗
              </a>
            </p>
          )
      )}
    </>
  );
}
export function Visitor({
  seller,
  call,
  initial,
  canSign = false,
  preview = false,
  access = "",
  origin = "",
}: {
  seller: string;
  call: Call;
  initial?: PublicCalendar | null;
  canSign?: boolean;
  preview?: boolean;
  access?: string;
  origin?: string;
}) {
  const [data, set] = useState(initial),
    [zone, tz] = useState("UTC"),
    [selected, select] = useState(""),
    [slot, pick] = useState<Slot>(),
    [token, key] = useState(access),
    [booking, book] = useState<Booking>(),
    [answers, answer] = useState<string[]>([]),
    [contact, address] = useState(""),
    [code, verify] = useState(""),
    [offsets, cadence] = useState(""),
    [consent, allow] = useState(false),
    [filter, search] = useState("");
  const { run, busy, notice } = useFeedback();
  function load(b: Booking) {
    book(b);
    pick(undefined);
    address(b.contact);
    cadence(b.offsets.join(", "));
    allow(!!b.offsets.length);
    verify("");
  }
  useEffect(() => {
    tz(Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (preview) {
      set(initial);
      return;
    }
    let live = true;
    call("list")
      .then((v) => {
        if (live) set(v);
      })
      .catch(() => {
        if (live && !initial)
          set(
            access
              ? {
                  slots: [],
                  design: {
                    heading: "Your reservation",
                    enabled: false,
                    layout: "agenda",
                    filter: "",
                    color: "#21513b",
                  },
                  email: false,
                  sms: false,
                }
              : null
          );
      });
    if (access)
      void run(async () => {
        load((await call("manage", { token: access })).booking);
        return "";
      });
    return () => {
      live = false;
    };
  }, [seller, preview, initial, access]);
  if (
    !data ||
    (access && !booking) ||
    (!data.design.enabled && !access && !booking) ||
    (!data.slots.length && !access && !booking && !preview)
  )
    return access ? (
      <section className="ss-cal">{notice || "Loading reservation…"}</section>
    ) : null;
  const { design, slots } = data;
  const filtered = slots.filter((s) =>
    [design.filter, filter].every((q) =>
      (s.title + " " + s.location + " " + s.description)
        .toLowerCase()
        .includes(q.toLowerCase())
    )
  );
  const link =
    booking && !booking.cancelled
      ? `${typeof location === "undefined" ? "" : origin || location.origin}/calendar#${seller}.${token}`
      : "";
  return (
    <section
      className="ss-cal"
      id="events"
      style={{ "--cal": design.color } as React.CSSProperties}
    >
      <CalendarStyle />
      <h2>{design.heading}</h2>
      <div className="cal-row">
        <Zone
          value={zone}
          onChange={(v) => {
            tz(v);
            select("");
          }}
        />
        <label>
          Find events
          <input
            type="search"
            value={filter}
            onChange={(e) => {
              search(e.target.value);
              select("");
            }}
            placeholder="Title or location"
          />
        </label>
      </div>
      {booking && (
        <article>
          <h3>
            {booking.cancelled ? "Cancelled" : "Confirmed"}
            <span> {booking.title}</span>
          </h3>
          {when(booking, zone)}
          {link && (
            <>
              <p>
                Save this private link to manage your booking. Anyone with it
                can make changes.
              </p>
              <input
                aria-label="Private booking link"
                readOnly
                onFocus={(e) => e.target.select()}
                value={link}
              />
              <p>Choose another available event below to reschedule.</p>
              <Confirm
                question={"Cancel reservation?"}
                action="Cancel reservation"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    load((await call("cancel", { token })).booking);
                    void call("list")
                      .then(set)
                      .catch(() => {});
                    return "Reservation cancelled.";
                  })
                }
              >
                Cancel reservation
              </Confirm>
            </>
          )}
        </article>
      )}
      {(slot || link) && (
        <article id="reservation">
          {slot && (
            <>
              <EventDetails slot={slot} zone={zone} />
              {slot.questions.map((q, i) => (
                <label key={i}>
                  {q.label}
                  {q.required ? " *" : " (optional)"}
                  <input
                    required={q.required}
                    value={answers[i] ?? ""}
                    onChange={(e) => {
                      const next = slot.questions.map(
                        (_, j) => answers[j] ?? ""
                      );
                      next[i] = e.target.value;
                      answer(next);
                    }}
                  />
                </label>
              ))}
            </>
          )}
          <h3>{link ? "Manage reminders" : "Reminders (optional)"}</h3>
          <p>
            {!data.sms && "SMS unavailable. "}
            {!data.email && "Email unavailable."} Leave blank for no reminders.
          </p>
          <div className="cal-row">
            <label>
              Email or phone (+country code)
              <input
                value={contact}
                onChange={(e) => {
                  address(e.target.value.trim());
                  verify("");
                  allow(false);
                }}
              />
            </label>
            <label>
              Minutes before, separated by commas
              <input
                placeholder="1440, 60, 15"
                value={offsets}
                onChange={(e) => cadence(e.target.value)}
              />
            </label>
          </div>
          {contact && (
            <>
              <label>
                {contact.startsWith("+") ? (
                  <>
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => {
                        allow(e.target.checked);
                        if (!e.target.checked) cadence("");
                      }}
                    />{" "}
                    Yes, text me booking verification codes and reminders from
                    Self-sown. Message frequency varies. Msg & data rates may
                    apply. Reply STOP to opt out, HELP for help. Consent is not
                    a condition of purchase. See our{" "}
                    <a
                      href="/terms"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Terms
                    </a>{" "}
                    and{" "}
                    <a
                      href="/privacy"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Privacy Policy
                    </a>
                    .
                  </>
                ) : (
                  "Send a verification code to this email."
                )}
              </label>
              {booking?.contact !== contact && (
                <div className="cal-row">
                  <button
                    disabled={
                      busy ||
                      (contact.startsWith("+") && !consent) ||
                      (contact.startsWith("+") ? !data.sms : !data.email)
                    }
                    onClick={() =>
                      void run(async () => {
                        await call("code", { token, consent, contact });
                        return "Enter the code within 10 minutes.";
                      })
                    }
                  >
                    Send code
                  </button>
                  <label>
                    Verification code
                    <input
                      value={code}
                      onChange={(e) => verify(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </>
          )}
          <div className="cal-row">
            <button
              disabled={busy}
              className="primary"
              onClick={() =>
                void run(async () => {
                  const result = await call(link ? "change" : "book", {
                    token,
                    contact,
                    consent,
                    code: code || undefined,
                    offsets: offsets.trim()
                      ? offsets.split(",").map(Number)
                      : [],
                    ...(slot
                      ? { key: slot.key, from: slot.from, answers }
                      : {}),
                  });
                  load(result.booking);
                  void call("list")
                    .then(set)
                    .catch(() => {});
                  return "Saved. Keep your private link.";
                })
              }
            >
              {link
                ? slot
                  ? "Confirm new time"
                  : "Update reminders"
                : "Confirm booking"}
            </button>
            {!!booking?.offsets.length && (
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    load(
                      (
                        await call("change", {
                          token,
                          offsets: [],
                          contact: booking.contact,
                        })
                      ).booking
                    );
                    return "Reminders stopped.";
                  })
                }
              >
                Stop reminders
              </button>
            )}
            {slot && <button onClick={() => pick(undefined)}>Back</button>}
          </div>
        </article>
      )}
      {notice}
      {design.layout === "calendar" && (
        <Month
          days={filtered.map((s) => day(s, zone))}
          selected={selected}
          select={select}
        />
      )}
      <div className={design.layout}>
        {filtered
          .filter((s) => !selected || day(s, zone) === selected)
          .map((s) => (
            <article key={s.key}>
              <EventDetails slot={s} zone={zone} />
              <div className="cal-row">
                {s.capacity > 0 && (
                  <button
                    className="primary"
                    disabled={preview || !s.available || busy}
                    onClick={() => {
                      if (!link) {
                        address("");
                        verify("");
                        allow(false);
                        cadence("");
                      }
                      pick(s);
                      answer([]);
                      if (!link) {
                        book(undefined);
                        key(
                          Array.from(
                            crypto.getRandomValues(new Uint8Array(32)),
                            (n) => n.toString(16).padStart(2, "0")
                          ).join("")
                        );
                      }
                      setTimeout(
                        () =>
                          document
                            .getElementById("reservation")
                            ?.scrollIntoView({ block: "center" }),
                        50
                      );
                    }}
                  >
                    {s.available
                      ? `${link ? "Move here" : "Book"}, ${s.available} open`
                      : "Unavailable"}
                  </button>
                )}
                {canSign && !preview && (
                  <Confirm
                    action="Publish attendance"
                    question={
                      "Publish your attendance publicly on Nostr? This is NOT a booking."
                    }
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await call("rsvp", {
                          templates: [rsvp(s, seller, "accepted", randomId())],
                        });
                        return "Public RSVP published.";
                      })
                    }
                  >
                    Public RSVP
                  </Confirm>
                )}
              </div>
            </article>
          ))}
      </div>
      {!filtered.length && <p>No matching dates.</p>}
    </section>
  );
}
