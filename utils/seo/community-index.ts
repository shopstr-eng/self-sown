// Only the public title and description are available before the relay feed loads.
// ponytail: hold the identified thin pages out until their public descriptions
// provide enough useful copy for crawlers.
const THIN_COMMUNITY_NAMES = new Set([
  "cafd crew",
  "naughties' garden",
  "milk market maxis",
]);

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
    !THIN_COMMUNITY_NAMES.has(normalize(name)) &&
    text.length >= 100 &&
    text !== normalize(name) &&
    !/^(?:test|testing|coming soon|no description|tbd|n\/a)[.! ]*$/.test(
      text
    ) &&
    new Set(text.match(/[\p{L}\p{N}]+/gu)).size >= 3
  );
}
