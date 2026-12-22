// Only the public title and description are available before the relay feed loads.
export function indexableCommunity({
  name,
  description,
}: {
  name: string;
  description: string;
}) {
  const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  if (typeof description !== "string" || typeof name !== "string") return false;
  const text = normalize(description);
  return (
    !!name.trim() &&
    text !== normalize(name) &&
    !/^(?:test|testing|coming soon|no description|tbd|n\/a)[.! ]*$/.test(
      text
    ) &&
    new Set(text.match(/[\p{L}\p{N}]+/gu)).size >= 3
  );
}
