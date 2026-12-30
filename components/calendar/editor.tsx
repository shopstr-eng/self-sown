import { useEffect, useState } from "react";
import type {
  Call,
  OwnerCalendar,
  Series,
  Slot,
  PublicCalendar,
} from "../../utils/calendar/model";
import { Visitor } from "./visitor";
import {
  Confirm,
  randomId,
  CalendarStyle,
  Zone,
  useFeedback,
  when,
} from "./common";
function blank(): Series {
  return {
    id: randomId(),
    title: "",
    description: "",
    location: "",
    image: "",
    start: "",
    end: "",
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    repeat: "once",
    interval: 1,
    count: 0,
    until: "",
    blocked: [],
    capacity: 0,
    links: [],
    questions: [],
    exceptions: {},
  };
}
export function Editor({ seller, call }: { seller: string; call: Call }) {
  const [data, set] = useState<OwnerCalendar>(),
    [draft, edit] = useState<Series>(),
    [one, only] = useState(""),
    [allDay, dates] = useState(false),
    [preview, show] = useState<PublicCalendar>(),
    { busy, notice, run } = useFeedback();
  useEffect(() => {
    void run(async () => {
      set(await call("dashboard"));
      return "";
    });
  }, [seller]);
  function start(d: Series, key = "") {
    only(key);
    dates(d.start.length === 10);
    edit(d);
    show(undefined);
    setTimeout(() => document.getElementById("cal-edit")?.scrollIntoView(), 30);
  }
  function patch(fields: Partial<Series>) {
    if (draft) edit({ ...draft, ...fields });
    show(undefined);
  }
  if (!data)
    return (
      <div className="ss-cal">
        <CalendarStyle />
        {notice || "Loading calendar…"}
        <button
          onClick={() =>
            void run(async () => {
              set(await call("dashboard"));
              return "";
            })
          }
        >
          Reload
        </button>
      </div>
    );
  const { series, slots, design, pending, bookings, version } = data;
  function display(fields: Partial<typeof design>) {
    set({ ...data!, design: { ...design, ...fields } });
    show(undefined);
  }
  function modified(d: Series, remove = false) {
    const old = series.find((v) => v.id === d.id);
    if (!old) return [...series, d];
    if (one) {
      const {
        start,
        end,
        zone,
        title,
        description,
        image,
        location,
        links,
        questions,
        capacity,
      } = d;
      return series.map((v) =>
        v !== old
          ? v
          : {
              ...v,
              exceptions: {
                ...v.exceptions,
                [one]: remove
                  ? null
                  : {
                      start,
                      end,
                      zone,
                      title,
                      description,
                      image,
                      location,
                      links,
                      questions,
                      capacity,
                    },
              },
            }
      );
    }
    return remove
      ? series.filter((v) => v !== old)
      : series.map((v) => (v === old ? d : v));
  }
  function save(next: Series[], sample = false) {
    void run(async () => {
      const result = await call(sample ? "preview" : "save", {
        series: next,
        design,
        version,
      });
      if (sample) {
        show(result);
        return "Preview only. Save to update the stall.";
      }
      set(result);
      edit(undefined);
      show(undefined);
      return result.pending.length
        ? "Saved on stall. Publish pending changes to Nostr below."
        : "Calendar saved.";
    });
  }
  const dateType = allDay ? "date" : "datetime-local";
  function occurrence(s: Slot) {
    const [id, index] = s.key.split(".");
    start({ ...series.find((v) => v.id === id)!, ...s }, index);
  }
  return (
    <div className="ss-cal">
      <CalendarStyle />
      <h2>Events & Bookings</h2>
      <p>Share public dates on your stall. Guest details stay private.</p>
      <details>
        <summary>Stall layout & visibility</summary>
        <div className="cal-row">
          <label>
            Heading
            <input
              value={design.heading}
              onChange={(e) => display({ heading: e.target.value })}
            />
          </label>
          <label>
            Layout
            <select
              value={design.layout}
              onChange={(e) =>
                display({ layout: e.target.value as typeof design.layout })
              }
            >
              {["agenda", "cards", "calendar"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Accent
            <input
              type="color"
              value={design.color}
              onChange={(e) => display({ color: e.target.value })}
            />
          </label>
          <label>
            Only show matching events
            <input
              placeholder="All events"
              value={design.filter}
              onChange={(e) => display({ filter: e.target.value })}
            />
          </label>
        </div>
        <div className="cal-row">
          <label>
            <input
              type="checkbox"
              className="ss-toggle"
              checked={design.enabled}
              onChange={(e) => display({ enabled: e.target.checked })}
            />{" "}
            Show on stall
          </label>
          <button disabled={busy} onClick={() => save(series)}>
            Save display
          </button>
        </div>
      </details>
      <div className="cal-row">
        <button className="primary" onClick={() => start(blank())}>
          + New event
        </button>
        <button onClick={() => show({ ...data, design })}>Preview stall</button>
      </div>
      {draft && (
        <article id="cal-edit">
          <h3>{one ? "Edit this occurrence" : "Event details"}</h3>
          <label>
            Event title
            <input
              value={draft.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          <label>
            Description
            <textarea
              value={draft.description}
              onChange={(e) => patch({ description: e.target.value })}
            />
          </label>
          <div className="cal-row">
            <label>
              Location
              <input
                value={draft.location}
                onChange={(e) => patch({ location: e.target.value })}
              />
            </label>
            <label>
              Image URL
              <input
                type="url"
                value={draft.image}
                onChange={(e) => patch({ image: e.target.value })}
              />
            </label>
          </div>
          {draft.links.map((l, i) => (
            <div className="cal-row" key={i}>
              {(["label", "url"] as const).map((k) => (
                <label key={k}>
                  {k === "label" ? "Link label" : "Destination URL"}
                  <input
                    value={l[k]}
                    onChange={(e) =>
                      patch({
                        links: draft.links.map((v, j) =>
                          j === i ? { ...l, [k]: e.target.value } : v
                        ),
                      })
                    }
                  />
                </label>
              ))}
              <button
                onClick={() =>
                  patch({ links: draft.links.filter((v) => v !== l) })
                }
              >
                Remove link
              </button>
            </div>
          ))}
          <button
            onClick={() =>
              patch({ links: [...draft.links, { label: "", url: "" }] })
            }
          >
            + Link
          </button>
          <div className="cal-row">
            <label>
              <input
                type="checkbox"
                className="ss-toggle"
                checked={allDay}
                onChange={() => {
                  dates(!allDay);
                  patch({ start: "", end: "" });
                }}
              />{" "}
              All day / stay
            </label>
            <Zone value={draft.zone} onChange={(zone) => patch({ zone })} />
          </div>
          <div className="cal-row">
            <label>
              Start
              <input
                type={dateType}
                value={draft.start}
                onChange={(e) => patch({ start: e.target.value })}
              />
            </label>
            <label>
              {allDay ? "Checkout / first day after" : "End"}
              <input
                type={dateType}
                value={draft.end}
                onChange={(e) => patch({ end: e.target.value })}
              />
            </label>
            <label>
              Capacity (0 = display only)
              <input
                type="number"
                min={0}
                value={draft.capacity}
                onChange={(e) => patch({ capacity: +e.target.value })}
              />
            </label>
          </div>
          {!one && (
            <>
              <div className="cal-row">
                <label>
                  Repeat
                  <select
                    value={draft.repeat}
                    onChange={(e) =>
                      patch({ repeat: e.target.value as Series["repeat"] })
                    }
                  >
                    {["once", "daily", "weekly", "monthly", "yearly"].map(
                      (v) => (
                        <option key={v}>{v}</option>
                      )
                    )}
                  </select>
                </label>
                {draft.repeat !== "once" && (
                  <>
                    <label>
                      Every (interval)
                      <input
                        type="number"
                        min={1}
                        value={draft.interval}
                        onChange={(e) => patch({ interval: +e.target.value })}
                      />
                    </label>
                    <label>
                      Count (0 = ongoing)
                      <input
                        type="number"
                        min={0}
                        value={draft.count}
                        onChange={(e) => patch({ count: +e.target.value })}
                      />
                    </label>
                    <label>
                      Until
                      <input
                        type="date"
                        value={draft.until}
                        onChange={(e) => patch({ until: e.target.value })}
                      />
                    </label>
                  </>
                )}
              </div>
              <label>
                Blocked dates (YYYY-MM-DD, comma separated)
                <input
                  value={draft.blocked.join(",")}
                  onChange={(e) =>
                    patch({
                      blocked: e.target.value
                        ? e.target.value.split(",").map((v) => v.trim())
                        : [],
                    })
                  }
                />
              </label>
            </>
          )}
          {draft.questions.map((q, i) => (
            <div className="cal-row" key={i}>
              <label>
                Guest question
                <input
                  value={q.label}
                  onChange={(e) =>
                    patch({
                      questions: draft.questions.map((v) =>
                        v === q ? { ...q, label: e.target.value } : v
                      ),
                    })
                  }
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  className="ss-toggle"
                  checked={q.required}
                  onChange={(e) =>
                    patch({
                      questions: draft.questions.map((v) =>
                        v === q ? { ...q, required: e.target.checked } : v
                      ),
                    })
                  }
                />{" "}
                Required
              </label>
              <button
                onClick={() =>
                  patch({ questions: draft.questions.filter((v) => v !== q) })
                }
              >
                Remove
              </button>
            </div>
          ))}
          <button
            onClick={() =>
              patch({
                questions: [...draft.questions, { label: "", required: true }],
              })
            }
          >
            + Guest question
          </button>
          <div className="cal-row">
            <button
              disabled={busy}
              className="primary"
              onClick={() => save(modified(draft))}
            >
              Save {one ? "date" : "event"}
            </button>
            <button disabled={busy} onClick={() => save(modified(draft), true)}>
              Preview
            </button>
            <button onClick={() => edit(undefined)}>Discard</button>
            {series.some((s) => s.id === draft.id) && (
              <Confirm
                key={draft.id + one}
                action={one ? "Cancel date" : "Cancel series"}
                question={
                  one
                    ? "Cancel this occurrence?"
                    : "Cancel the entire event series?"
                }
                disabled={busy}
                onClick={() => save(modified(draft, true))}
              >
                Cancel {one ? "date" : "series"}
              </Confirm>
            )}
          </div>
        </article>
      )}
      {preview && (
        <Visitor preview seller={seller} initial={preview} call={call} />
      )}
      {series.map((s) => (
        <article key={s.id}>
          <h3>{s.title}</h3>
          <div className="cal-row">
            <span>{s.start}</span>
            <span>{s.zone}</span>
            <span>{s.repeat}</span>
          </div>
          <div className="cal-row">
            <button onClick={() => start(s)}>Edit event / series</button>
          </div>
          <details>
            <summary>Individual dates</summary>
            {slots
              .filter((v) => v.key.startsWith(s.id + "."))
              .map((v) => (
                <div key={v.key} className="cal-row">
                  {when(v, v.zone)}
                  <span>{v.available} open</span>{" "}
                  <button onClick={() => occurrence(v)}>Edit date</button>
                </div>
              ))}
          </details>
        </article>
      ))}
      {pending.length > 0 && (
        <article>
          <h3>Nostr publication pending</h3>
          <p>
            Sign the next {pending.length} public updates. Recurring schedules
            show the next 32 dates per series. Return here to sync new dates as
            time passes.
          </p>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result = await call("publish", { templates: pending });
                set(result);
                return result.pending.length
                  ? "More updates pending."
                  : "Published to Nostr.";
              })
            }
          >
            Sign & publish
          </button>
        </article>
      )}
      <h3>Reservations</h3>
      {!bookings.length && <p>No reservations yet.</p>}
      {bookings.map((b) => (
        <article key={b.id}>
          <strong>
            {b.title}
            <span>
              {when(b, Intl.DateTimeFormat().resolvedOptions().timeZone)}
            </span>
          </strong>
          <p>{b.contact}</p>
          {b.answers.map((a, i) => (
            <p key={i}>
              {a.label}: {a.value}
            </p>
          ))}
          {b.cancelled ? (
            "Cancelled"
          ) : (
            <Confirm
              question={"Cancel this reservation and stop reminders?"}
              action="Cancel reservation"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  set(await call("cancelBooking", { id: b.id }));
                  return "Cancelled.";
                })
              }
            >
              Cancel reservation
            </Confirm>
          )}
        </article>
      ))}
      {notice}
    </div>
  );
}
