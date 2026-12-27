// Browser-only onboarding state: unsaved drafts and which steps were finished.
// Keyed by pubkey so a second account on the same device never sees it.
// Never put secrets or keys in here.
export type OnboardingStep = "stall" | "product" | "payments";

const draftKey = (form: string, pubkey: string) =>
  `ss:onboarding-draft:${form}:${pubkey}`;
const stepsKey = (pubkey: string) => `ss:onboarding-done:${pubkey}`;

function read<T>(key: string): T | undefined {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : undefined;
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage is optional */
  }
}

export const readDraft = <T extends Record<string, string>>(
  form: "stall" | "product",
  pubkey: string
): Partial<T> | undefined => read<Partial<T>>(draftKey(form, pubkey));

// Empty fields are dropped, and an empty draft is removed.
export function writeDraft(
  form: "stall" | "product",
  pubkey: string,
  fields: Record<string, string>
) {
  const filled = Object.entries(fields).filter(([, value]) => value !== "");
  write(
    draftKey(form, pubkey),
    filled.length ? Object.fromEntries(filled) : undefined
  );
}

export const clearDraft = (form: "stall" | "product", pubkey: string) =>
  write(draftKey(form, pubkey), undefined);

export function readDoneSteps(pubkey: string): OnboardingStep[] {
  const steps = read<OnboardingStep[]>(stepsKey(pubkey));
  return Array.isArray(steps) ? steps : [];
}

export function markStepDone(pubkey: string, step: OnboardingStep) {
  write(stepsKey(pubkey), [...new Set([...readDoneSteps(pubkey), step])]);
}
