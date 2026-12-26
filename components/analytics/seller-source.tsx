import { useState } from "react";

const choices = {
  chatgpt: "ChatGPT",
  other_ai: "Another AI assistant",
  search: "Search engine",
  social: "Social media",
  referral: "A friend or another seller",
  other: "Other",
};
export function useSellerSource() {
  const [source, setSource] = useState("");
  const field = (
    <label className="mb-5 block text-left text-sm font-bold text-black">
      How did you hear about Self-sown?{" "}
      <span className="font-normal">(optional)</span>
      <select
        className="mt-2 block w-full min-w-0 rounded-md border-2 border-black bg-white p-3 text-base font-normal"
        value={source}
        onChange={(e) => setSource(e.target.value)}
      >
        <option value="">Prefer not to say</option>
        {Object.entries(choices).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  return { field, source };
}

// Only the consented tag subscribes. Never pass account data to the listener.
export const signupEvent = "ss:seller-created";
export function validSource(value: unknown) {
  return typeof value === "string" && Object.hasOwn(choices, value)
    ? value
    : undefined;
}
// Stall signup funnel. Names only: no account data ever passes through here.
type StallStep = "stall_signup_start" | "stall_signup_complete";
const stallQueue: StallStep[] = [];
let sendStall: ((step: StallStep) => void) | undefined;
function flushStall() {
  if (!sendStall) return;
  for (const step of stallQueue.splice(0)) {
    try {
      sessionStorage.setItem("ss:" + step, "1");
    } catch {
      /* storage is optional */
    }
    sendStall(step);
  }
}
// Child effects run before the consented tag subscribes, so queue until then.
// Nothing is queued without stored consent. Each step is sent once per tab.
function reportStall(step: StallStep) {
  try {
    if (localStorage.getItem("ss_ga4_analytics_consent_v1") !== "granted")
      return;
    if (sessionStorage.getItem("ss:" + step)) return;
  } catch {
    return;
  }
  if (!stallQueue.includes(step)) stallQueue.push(step);
  flushStall();
}
export const stallSignupStarted = () => reportStall("stall_signup_start");
export const stallSignupCompleted = () => reportStall("stall_signup_complete");
export function subscribeStallSignup(send: (step: StallStep) => void) {
  sendStall = send;
  flushStall();
  return () => {
    sendStall = undefined;
  };
}

const reported = new Set<string>();
let measuring = false;
export function enableSignupMeasurement(enabled: boolean) {
  measuring = enabled;
  if (!enabled) {
    stallQueue.length = 0;
    finishRole(undefined, false, "");
  }
}
export function sellerCreated(pubkey: string, source: string) {
  if (!pubkey || reported.has(pubkey)) return;
  reported.add(pubkey);
  window.dispatchEvent(
    new CustomEvent(signupEvent, { detail: validSource(source) })
  );
}

// A role choice alone isn't a signup. Carry proof of fresh local key creation
// to the role picker in this tab only, and consume it on either role.
const pending = "ss:new-key-role";
let fresh: { pubkey: string; at: number } | undefined;
export function awaitRole(pubkey: string) {
  if (!measuring) return;
  fresh = { pubkey, at: Date.now() };
  try {
    sessionStorage.setItem(pending, JSON.stringify(fresh));
  } catch {
    /* use memory */
  }
}
export function finishRole(
  pubkey: string | undefined | null,
  seller: boolean,
  source: string
) {
  let entry = fresh;
  fresh = undefined;
  try {
    const value = sessionStorage.getItem(pending);
    sessionStorage.removeItem(pending);
    if (!entry && value) entry = JSON.parse(value);
  } catch {
    /* storage is optional */
  }
  if (
    seller &&
    pubkey &&
    entry?.pubkey === pubkey &&
    Date.now() - entry.at >= 0 &&
    Date.now() - entry.at < 1800000
  )
    sellerCreated(pubkey, source);
}
