import { SEO_PAGE_META } from "./meta";
import type { SeoPageContent } from "./model";
import { byline, examples, sources, researchPath } from "./farm-costs";
const pricing = { href: "/pricing", label: "Self-sown plans and limits" };
export const research = {
  href: researchPath,
  label: "Compare 12 stores at three sales volumes",
};
const acquisition = {
  href: "https://www.tdjakes.org/news/t-d-jakes-enterprises-acquires-castiron-to-launch-innovative-e-commerce-platform-nourysh",
  label: "T.D. Jakes Enterprises: Castiron acquisition, November 22, 2024",
};
const caveat =
  "T.D. Jakes Enterprises announced its acquisition of Castiron to launch Nourysh in November 2024. We could not verify new Castiron seller accounts or current checkout terms. We exclude old price cards from the cost comparison.";
const bakery = {
  href: "/best/cottage-bakery-sourdough-preorders",
  label: "Plan a sourdough preorder",
};
const alternatives = {
  href: "/alternatives/castiron",
  label: "Four Castiron alternatives",
};
const home = { href: "/vs/homegrown", label: "Self-sown vs Homegrown" };
export function pageInfo(path: string, h1: string) {
  const meta = SEO_PAGE_META[path]!;
  return {
    path,
    h1,
    metaTitle: meta.title,
    metaDescription: meta.description,
    disclosure: byline,
  };
}
export const castiron: SeoPageContent = {
  ...pageInfo("/vs/castiron", "Self-sown vs Castiron for a home bakery"),
  kind: "vs",
  intro: [
    "For a new pickup menu, use a store where you can test a live order. Self-sown Free lets you list a batch and take payment at pickup. If you used Castiron for custom cakes, test your entire quote and deposit process before moving.",
    caveat,
  ],
  bestIf: [
    {
      ifYou: "Best if you want $0 platform fees and your own stall",
      pick: "Self-sown Free",
    },
    {
      ifYou: "Best if you still need Castiron invoices and custom-cake quotes",
      pick: "Keep the current Castiron workflow until a replacement is verified",
    },
  ],
  table: {
    columns: ["Decision", "Self-sown Free", "Castiron"],
    rows: [
      [
        "Opening a shop",
        "No setup or monthly charge",
        "New enrollment unverified",
      ],
      ["Card orders", "Connect Stripe or Square", "Current rate unverified"],
      [
        "Custom work",
        "Agree on details before listing a fixed price",
        "Check access to past invoices",
      ],
    ],
  },
  sections: [
    {
      heading: "Keep open orders separate",
      paragraphs: [
        "Keep a private record of paid deposits, pickup dates and changes to each design. Reconcile each balance before asking a customer to use a new payment link. For regular bread orders, try one fixed-price batch first.",
      ],
    },
  ],
  faq: [
    {
      q: "Can I import Castiron invoices?",
      a: "There is no dedicated Castiron invoice import. Keep copies you are entitled to retain and reconcile payments manually.",
    },
    {
      q: "Can I keep my old shop link?",
      a: "If you own the domain, you can point it to a Herd storefront. You cannot assume control of a URL on another company’s domain.",
    },
  ],
  related: [alternatives, bakery, pricing, acquisition],
};
export const homegrown: SeoPageContent = {
  ...pageInfo(home.href, "Self-sown vs Homegrown for weekly pickup"),
  kind: "vs",
  intro: [
    "Homegrown costs $120 a year with annual billing or $12.50 month to month. Pick it if its local delivery and pickup schedule saves you time. Choose Self-sown Free for a basic stall with no fixed cost, particularly if you close for winter.",
  ],
  bestIf: [
    {
      ifYou: "Best if you want $0 platform fees and your own stall",
      pick: "Self-sown Free",
    },
    {
      ifYou: "Best if local delivery windows save you time",
      pick: "Homegrown",
    },
  ],
  sections: [
    examples("home"),
    {
      heading: "Try a short season",
      paragraphs: [
        "Six paid months of Homegrown at $12.50 cost $75. Check what happens to your listings when you cancel. On Self-sown Free you can leave the stall up. A custom domain requires Herd or Wrangler, so compare $168 per year for Herd if branding matters.",
      ],
    },
  ],
  faq: [
    {
      q: "Do both charge a percentage of sales?",
      a: "Neither requires a platform commission. Homegrown lists 2.9% plus $0.30 for cards. On Self-sown your processor sets the rate.",
    },
    {
      q: "How should I test delivery?",
      a: "Try an address outside the route and one at the boundary. Check the minimum order and fee before promising delivery.",
    },
  ],
  related: [
    bakery,
    research,
    ...sources("free", "home"),
    {
      href: "https://findhomegrown.com/signup",
      label: "Homegrown pickup and delivery examples",
    },
  ],
};
export const castironAlternatives: SeoPageContent = {
  ...pageInfo(alternatives.href, "Four Castiron alternatives for food sellers"),
  kind: "alternatives",
  intro: [
    "Start with Self-sown for simple pickup, Homegrown for neighborhood routes, Hotplate for timed drops or Square for a market booth. Test a real menu before moving open orders.",
    caveat,
  ],
  table: {
    columns: ["Store", "Choose it for", "Cost to check"],
    rows: [
      [
        "Self-sown Free",
        "Weekly preorder link",
        "$0 monthly plus card processing",
      ],
      [
        "Homegrown",
        "Local delivery windows",
        "$10/month billed annually plus processing",
      ],
      [
        "Hotplate",
        "SMS reminders and countdowns",
        "Customer pays 5% + $0.55; seller pays processing",
      ],
      [
        "Square Free",
        "Online orders alongside POS",
        "3.3% + $0.30 per online card order",
      ],
    ],
  },
  sections: [
    {
      heading: "Switch between pickup dates",
      bullets: [
        "Save the open-order list and outstanding balances privately. Keep marketing consent separate from order contacts.",
        "Rebuild one menu with quantities, allergens and pickup instructions. Compare the checkout total and payout.",
        "Finish the old batch, then update your store link and QR code before the next sale.",
      ],
    },
  ],
  faq: [
    {
      q: "Which option has no monthly charge?",
      a: "Self-sown Free, Square Free and Hotplate have no monthly subscription. Compare card rates and buyer fees.",
    },
    {
      q: "What if my business relies on custom quotes?",
      a: "Test revisions, deposits and final invoices before switching. A fixed-price preorder alone may not cover those needs.",
    },
  ],
  related: [
    bakery,
    home,
    research,
    acquisition,
    ...sources("free", "home", "hot", "square"),
  ],
};
export const bakeryGuide: SeoPageContent = {
  ...pageInfo(bakery.href, "Sourdough preorders for cottage bakeries"),
  kind: "best",
  intro: [
    "For a weekly bake with a fixed loaf count, use Self-sown Free and a dated pickup listing. For a drop that sells out in minutes, compare Hotplate’s countdown and text alerts against what customers pay at checkout.",
  ],
  bestIf: [
    {
      ifYou: "Best if you want $0 platform fees and your own stall",
      pick: "Self-sown Free",
    },
    {
      ifYou: "Best if a sell-out drop needs countdown and text alerts",
      pick: "Hotplate",
    },
  ],
  table: {
    columns: ["One $20 basket", "Buyer pays", "Baker receives"],
    rows: [
      ["Self-sown, cash at pickup", "$20", "$20"],
      ["Self-sown, Stripe", "$20", "$19.12"],
      ["Hotplate, card", "$21.55", "$19.08"],
    ],
  },
  sections: [
    {
      heading: "How the $20 example works",
      paragraphs: [
        "Before tax, tips, ingredients and packaging, Stripe at 2.9% + $0.30 costs $0.88. Hotplate adds 5% + $0.55 to the basket, then charges the baker 2.9% + $0.30 on $21.55. We assume no donation.",
      ],
    },
    {
      heading: "Plan a 24-loaf Saturday bake",
      bullets: [
        "Reserve four loaves for walk-ups. List 20 for preorder, split into 12 plain and eight seeded.",
        "State the pickup window and Wednesday cutoff on both listings. Close sales manually at the cutoff, even if stock remains.",
        "Before mixing, reconcile paid orders and pay-at-pickup orders. Label each bag and record handoffs.",
      ],
    },
  ],
  faq: [
    {
      q: "Can I ship cottage bread?",
      a: "Verify your state and local rules for permitted foods, sales channels, labels and delivery before offering shipping.",
    },
    {
      q: "How do I avoid overselling at the market?",
      a: "Keep the walk-up allocation separate from preorder stock and test the last available loaf before announcing the sale.",
    },
  ],
  related: [alternatives, home, research, ...sources("free", "hot")],
};
