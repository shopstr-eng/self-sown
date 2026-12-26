import { useState } from "react";
import type { Slot } from "../../utils/calendar/model";
export function CalendarStyle() {
  return (
    <style>{`
.ss-cal{font:inherit;max-width:68rem;margin:auto;padding:clamp(14px,3vw,32px);overflow-wrap:anywhere;line-height:1.5;--cal:#21513b}
.ss-cal *{box-sizing:border-box}.ss-cal h2,.ss-cal h3{font-weight:750;line-height:1.2;margin:0 0 12px}.ss-cal h2{font-size:1.8rem}.ss-cal h3{font-size:1.2rem}
.ss-cal .cal-row{display:flex;gap:12px;flex-wrap:wrap;align-items:end;margin:12px 0}.ss-cal label{display:block;font-size:14px;font-weight:600;flex:1;min-width:min(155px,100%)}
.ss-cal :is(input:not([type=checkbox]),textarea,select){display:block;min-height:42px;padding:8px;border:1px solid #87958b;border-radius:7px;background:white;color:#171916;width:100%;font:inherit;font-weight:400;font-size:16px;margin-top:4px}
.ss-cal button{font:inherit;cursor:pointer;border-radius:8px;border:1px solid currentColor;background:white;color:#19281d;padding:8px 14px;font-weight:650;min-height:42px}.ss-cal button.primary{background:var(--cal);color:white;border-color:transparent}.ss-cal button:hover{filter:brightness(.92)}.ss-cal button:disabled{opacity:.6;cursor:default}
.ss-cal article{border:1px solid #8886;padding:18px;border-radius:14px;min-width:0;margin:12px 0}.ss-cal .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:12px}.ss-cal img{height:clamp(144px,30vw,210px);width:100%;object-fit:cover;border-radius:8px;margin-bottom:12px}.ss-cal summary{cursor:pointer;font-weight:bold}.ss-cal a{text-decoration:underline}.ss-cal details{padding:10px 0}.ss-cal .week{display:grid;grid-template-columns:repeat(7,1fr);text-align:center;gap:3px}.ss-cal .week button{padding:0;min-width:0}.ss-cal .notice{padding:12px;border-radius:8px;background:#f2f6ef;color:#142717;position:sticky;bottom:4px;z-index:1}
`}</style>
  );
}
export function Zone({
  value,
  onChange,
}: {
  value: string;
  onChange: (zone: string) => void;
}) {
  const zones = Intl.supportedValuesOf?.("timeZone") ?? [];
  return (
    <label>
      Time zone
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {[...new Set(["UTC", value, ...zones])].map((z) => (
          <option key={z}>{z}</option>
        ))}
      </select>
    </label>
  );
}
export function when(
  s: Pick<Slot, "start" | "end" | "from" | "to">,
  zone: string
) {
  if (s.start.length === 10) return s.start + " → " + s.end + " (exclusive)";
  const fmt = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: zone,
  });
  return fmt.formatRange(s.from * 1000, s.to * 1000);
}
export function useFeedback() {
  const [message, set] = useState(""),
    [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    set("Working…");
    try {
      set(await fn());
    } catch (e) {
      set(e instanceof Error ? e.message : "Please retry.");
    } finally {
      setBusy(false);
    }
  }
  return {
    busy,
    run,
    notice: message ? (
      <div className="notice" role="status">
        {message}
      </div>
    ) : null,
  };
}

// Expo's local DOM bundles may not expose secure-context randomUUID.
export function randomId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  return Array.from(bytes, (n) => n.toString(16).padStart(2, "0"))
    .join("")
    .replace(/^(\w{8})(\w{4})(\w{4})(\w{4})(\w{12})$/, "$1-$2-$3-$4-$5");
}

// Native DOM views do not implement the browser confirmation panel.
export function Confirm({
  question,
  action,
  disabled,
  children,
  onClick,
}: {
  question: string;
  action: string;
  disabled: boolean;
  children: React.ReactNode;
  onClick: () => void;
}) {
  const [asking, ask] = useState(false);
  if (!asking)
    return (
      <button type="button" disabled={disabled} onClick={() => ask(true)}>
        {children}
      </button>
    );
  return (
    <div role="group" aria-label={question}>
      <p role="alert">{question}</p>
      <div className="cal-row">
        <button type="button" onClick={() => ask(false)}>
          Go back
        </button>
        <button
          type="button"
          disabled={disabled}
          className="primary"
          onClick={() => {
            ask(false);
            onClick();
          }}
        >
          {action}
        </button>
      </div>
    </div>
  );
}
