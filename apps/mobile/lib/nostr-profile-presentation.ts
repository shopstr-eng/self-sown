export type NostrProfilePresentation = {
  displayName: string;
  pictureUrl: string;
};

function trimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function getNostrProfilePresentation(
  content: unknown
): NostrProfilePresentation {
  if (!content || typeof content !== "object" || Array.isArray(content)) {
    return { displayName: "", pictureUrl: "" };
  }

  const profile = content as Record<string, unknown>;
  const deleted =
    profile.deleted === true ||
    ((trimmedString(profile.name) === "Deleted Account" ||
      trimmedString(profile.display_name) === "Deleted Account") &&
      trimmedString(profile.about) === "Deleted Account");
  const candidates = [
    trimmedString(profile.display_name),
    trimmedString(profile.name),
  ];
  const displayName = deleted
    ? "Deleted Account"
    : candidates.find((value) => value && !value.includes("@")) || "";
  const picture = trimmedString(profile.picture);

  return {
    displayName,
    pictureUrl: deleted ? "" : isHttpUrl(picture) ? picture : "",
  };
}
