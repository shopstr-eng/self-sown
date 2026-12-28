// Shared Free vs Herd feature lists so the landing page, the /pro upgrade page,
// and the onboarding plan step stay in sync. The Wrangler lifetime tier
// includes everything in Herd.

export const FREE_FEATURES: string[] = [
  "Unlimited product listings",
  "Custom stall design & page builder",
  "Custom product pages",
  "Community page",
  "Shippo shipping labels",
  "Stripe or Square payout setup",

  "Mobile app & point-of-sale (POS)",
  "Sell by weight or volume",
  "Subscribe & Save orders",
];

export const PRO_FEATURES: string[] = [
  "Everything in Free",
  "Affiliate management",
  "Discount codes",
  "Self-serve custom domains",
  "Automated email flows",
  "Email analytics & engagement stats",
  "Send email from your own domain",
  'Remove "Powered by Self-sown" & more stall options',

  "Sprout AI helper & agentic management tools",
];

// Wrangler (lifetime) includes everything in Herd PLUS the ability to run your
// OWN private, single-tenant copy of the store (self-host). Listed separately so
// the lifetime card can show the extra perk without implying it's in Herd.
export const WRANGLER_EXTRA_FEATURES: string[] = [
  "Self-host your own private copy of your store",
];
