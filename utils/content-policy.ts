// Browser-safe contract. Private messages, payments, reports and relay settings
// are deliberately outside public-content moderation.
export const PUBLIC_CONTENT_KINDS: ReadonlySet<number> = new Set([
  0, 1, 1111, 30009, 30019, 30023, 30402, 31555, 31922, 31923, 31924, 34550,
]);

export const CONTENT_POLICY_MESSAGE =
  "This content cannot be published or displayed on Self-sown. Adult content, unlawful activity, and graphic real-world violence are prohibited. Content that cannot be assessed is withheld; please try again or use supported images.";

export const CONTENT_POLICY_LIMITATION =
  "Self-sown checks supported public content on its own services. Checks can make mistakes and do not control independent Nostr relays or third-party hosts. Unassessed content is withheld on Self-sown.";

export type PublicContentEvent = {
  kind: number;
  content: string;
  tags: string[][];
};

export function isPublicContent(event: { kind: number }): boolean {
  return PUBLIC_CONTENT_KINDS.has(event.kind);
}

export async function requirePublicContent(
  event: PublicContentEvent,
  baseUrl = ""
): Promise<void> {
  if (!isPublicContent(event)) return;
  const response = await fetch(
    `${baseUrl.replace(/\/$/, "")}/api/content/assess`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ events: [event] }),
      signal: AbortSignal.timeout(45_000),
    }
  );
  if (!response.ok) throw new Error(CONTENT_POLICY_MESSAGE);
  const result = await response.json();
  if (result.allowed?.[0] !== true) throw new Error(CONTENT_POLICY_MESSAGE);
}

export async function filterPublicContent<T extends PublicContentEvent>(
  events: T[]
): Promise<T[]> {
  const approved: T[] = [];
  for (let i = 0; i < events.length; i += 10) {
    const batch = events.slice(i, i + 10);
    if (!batch.some(isPublicContent)) {
      approved.push(...batch);
      continue;
    }
    try {
      const response = await fetch("/api/content/assess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ events: batch }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!response.ok) {
        approved.push(...batch.filter((event) => !isPublicContent(event)));
        continue;
      }
      const result = await response.json();
      approved.push(
        ...batch.filter(
          (event, index) =>
            !isPublicContent(event) || result.allowed?.[index] === true
        )
      );
    } catch {
      approved.push(...batch.filter((event) => !isPublicContent(event)));
    }
  }
  return approved;
}

export async function requirePublicUpload(
  file: Blob,
  baseUrl = ""
): Promise<void> {
  const response = await fetch(
    `${baseUrl.replace(/\/$/, "")}/api/content/upload`,
    {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file,
      signal: AbortSignal.timeout(45_000),
    }
  );
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.allowed !== true) {
    throw new Error(
      typeof result?.error === "string" ? result.error : CONTENT_POLICY_MESSAGE
    );
  }
}
