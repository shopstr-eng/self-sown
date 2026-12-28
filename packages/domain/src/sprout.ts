// Sprout: the one name and voice for the AI assistant on web and mobile.
// Dependency-free so both apps can import it.

export const SPROUT_NAME = "Sprout";

export type SproutAudience = "seller" | "shop" | "marketplace";

export function sproutGreeting(
  audience: SproutAudience,
  name?: string | null
): string {
  const who = name?.trim();
  const hello = who ? `Hi ${who}, I'm Sprout.` : "Hi, I'm Sprout.";
  if (audience === "seller") {
    return `${hello} I help you run your stall. Ask about orders, listings or stock, or tell me what to change.`;
  }
  if (audience === "shop") {
    return `${hello} I know my way around this shop. What are you looking for?`;
  }
  return `${hello} I help people find local food and artisan goods on Self-sown. What are you hungry for?`;
}

const SELLER_LOADING_LINES = [
  "Sprout is rolling up its sleeves…",
  "Sprout is digging in…",
  "Sprout is turning the soil…",
  "Sprout is sorting the crates…",
  "Almost ripe…",
];

const BUYER_LOADING_LINES = [
  "Sprout is wandering the stalls…",
  "Sprout is peeking into the baskets…",
  "Sprout is sniffing out the good stuff…",
  "Sprout is comparing the harvest…",
  "Almost ripe…",
];

export const SPROUT_LOADING_INTERVAL_MS = 2500;
export const SPROUT_SCREEN_LOADING = "Waking Sprout up…";

export function sproutLoadingLine(
  audience: SproutAudience,
  step: number
): string {
  const lines =
    audience === "seller" ? SELLER_LOADING_LINES : BUYER_LOADING_LINES;
  // Hold on the last line rather than looping back to the start.
  return lines[Math.min(Math.max(step, 0), lines.length - 1)]!;
}
