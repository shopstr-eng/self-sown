// Sprout: the one name and voice for the AI assistant on web and mobile.
// Dependency-free so both apps can import it.

export const SPROUT_NAME = "Sprout";

// Change these when the routing service changes (OpenRouter now, Routstr later).
export const AI_ROUTING_PROVIDER = "OpenRouter";
export const AI_FEATURES_DISCLOSURE =
  "AI features are powered by third-party models accessed through OpenRouter, a model routing service. Prompts are sent to OpenRouter and the underlying model provider.";

export type SproutAudience = "seller" | "shop" | "marketplace";

export function sproutGreeting(
  audience: SproutAudience,
  name?: string | null
): string {
  const who = name?.trim();
  const hello = who ? `Sprout here, ${who}.` : "Sprout here.";
  if (audience === "seller") {
    return `${hello} Ask about orders, listings or stock, or tell me what to change.`;
  }
  if (audience === "shop") {
    return `${hello} Ask what this shop sells.`;
  }
  return `${hello} Ask about local food and artisan goods on Self-sown.`;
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

// The potted-sprout character.
const SPROUT_BODY =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M50 30 V18" fill="none" stroke="#111111" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><path d="M50 19 C46 6 33 3 23 7 C26 19 38 23 50 19Z" fill="#7BC04A" stroke="#111111" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><path d="M50 19 C53 8 64 4 76 6 C75 18 63 23 50 19Z" fill="#7BC04A" stroke="#111111" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><path d="M50 28 C68 28 78 44 78 64 V76 H22 V64 C22 44 32 28 50 28Z" fill="#7BC04A" stroke="#111111" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>';
const SPROUT_REST =
  '<path d="M44 64 Q50 70 56 64" fill="none" stroke="#111111" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><path d="M16 74 H84 V82 H16Z" fill="#FFD23F" stroke="#111111" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><path d="M22 82 H78 L72 96 H28Z" fill="#0E4B3F" stroke="#111111" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg>';

function sproutEye(x: number, look: number, blink: boolean): string {
  if (blink) {
    return `<path d="M${x - 6} 54 H${x + 6}" fill="none" stroke="#111111" stroke-width="3" stroke-linecap="round"/>`;
  }
  return `<ellipse cx="${x + look}" cy="54" rx="6" ry="7.2" fill="#111111"/><circle cx="${x + look + 2.2}" cy="51.2" r="2.3" fill="#fff"/>`;
}

function sproutSvg(look = 0, blink = false): string {
  return (
    SPROUT_BODY +
    sproutEye(39, look, blink) +
    sproutEye(61, look, blink) +
    SPROUT_REST
  );
}

export const SPROUT_ICON_SVG = sproutSvg();

// Frames shown while Sprout is working: look left, look right, blink.
export const SPROUT_WORKING_FRAMES: readonly string[] = [
  SPROUT_ICON_SVG,
  sproutSvg(-3),
  sproutSvg(-3),
  SPROUT_ICON_SVG,
  sproutSvg(3),
  sproutSvg(3),
  SPROUT_ICON_SVG,
  sproutSvg(0, true),
];
export const SPROUT_FRAME_MS = 300;

// One-color version for tab bars, tinted by the caller.
export function sproutGlyphSvg(color: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${color}"><path d="M11.4 6.6C10.6 3.2 7.6 1.8 3.8 2.4c.6 3.400 3.600 4.900 7.600 4.200ZM12.600 6.600c.800-3.400 3.800-4.800 7.600-4.200-.600 3.400-3.600 4.900-7.600 4.200Z"/><path fill-rule="evenodd" d="M12 6.500c-3.600 0-5.500 3.500-5.500 7.500v2h11v-2c0-4-1.900-7.500-5.500-7.500ZM9.600 10.400a1.100 1.400 0 1 0 .001 0ZM14.400 10.400a1.100 1.400 0 1 0 .001 0Z"/><path d="M4.500 16.500h15V19h-15ZM6 19.500h12L16.500 23h-9Z"/></svg>`;
}
