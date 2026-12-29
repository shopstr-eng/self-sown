import type { SeoPageContent } from "./model";
import { SEO_PAGE_META } from "./meta";

const guide = {
  href: "/best/free-farm-ecommerce-platform",
  label: "Compare free farm stores on a $100 order",
};
const grown = { href: "/vs/grownby", label: "Self-sown vs GrownBy" };
const local = {
  href: "/vs/locally-grown",
  label: "Self-sown vs Locally Grown",
};
const localSource = {
  href: "https://www.locallygrown.app/farm-marketing",
  label: "Locally Grown: farm pricing and pickup options",
};
const grownSource = {
  href: "https://coop.grownby.com/fees",
  label: "GrownBy: fees and processing",
};
const planSource = {
  href: "https://coop.grownby.com/free",
  label: "GrownBy: Free plan",
};
const disclosure =
  "By the Self-sown team. We sell optional upgrades. We checked the linked plans and fees on December 18, 2026.";
const terms =
  "Self-sown is a farm and artisan marketplace with free online stores. The required platform fee is 0% for both farmer and shopper. Sellers can choose to donate. Card payments cost whatever the seller’s Stripe or Square account charges.";
const basis =
  "The examples use a $100 US online card order before tax and delivery. We compare platform fees on the same order amount, before processing or optional donations.";
const us = ["Self-sown Free", "$0", "No required fee"];
const lg = [
  "Locally Grown",
  "$3",
  "Usually the shopper; the farm can absorb it",
];
const gb = ["GrownBy Free", "$2", "The farm can pass it to the shopper"];
const table = (...rows: string[][]) => ({
  columns: ["$0/month store", "Fee on $100", "Who pays?"],
  rows,
});
const fees = {
  q: "Can I take farm orders without paying a monthly fee?",
  a: "Yes. Self-sown Free includes unlimited listings and direct payments. Storefront design and custom product pages are free. Custom domains and discount codes are included with Herd ($21/month or $168/year on the web). You can take pickup orders without upgrading.",
};
function heading({ href }: typeof guide) {
  const { title, description } = SEO_PAGE_META[href]!;
  return {
    path: href,
    metaTitle: title,
    metaDescription: description,
    disclosure,
  };
}
export const freeFarmGuide: SeoPageContent = {
  ...heading(guide),
  kind: "best",
  h1: "Which free farm ecommerce platform fits your farm?",
  intro: [
    "Self-sown, GrownBy and Locally Grown all let a small farm open an online store for $0 a month. For a Saturday market preorder, the difference is how much the farmer keeps and what the customer sees at checkout.",
    basis,
  ],
  answerBlock: {
    heading: "What is a free online store for a small farm?",
    paragraph:
      "Ecommerce for farmers can start with a free online store in the farm's own style. Self-sown Free is a $0/month stall with unlimited listings and no required platform fee from Self-sown. GrownBy Free and Locally Grown also open for $0 a month; GrownBy charges 2% on online card and ACH payments, and Locally Grown lists a 3% transaction fee. Card processing is separate. Plans checked December 18, 2026.",
  },
  bestIf: [
    {
      ifYou: "Best if you want $0 platform fees and your own stall",
      pick: "Self-sown Free",
    },
    {
      ifYou: "Best if you need pick lists, packing lists, or online SNAP/EBT",
      pick: "GrownBy Free",
    },
    {
      ifYou: "Best if you want nearby shoppers and delivery priced by distance",
      pick: "Locally Grown",
    },
  ],
  table: table(us, gb, lg),
  sections: [
    {
      heading: "What does a month of pickup orders cost?",
      paragraphs: [
        "Suppose 20 families each order a $100 produce box by card. At $2,000 in sales, the required platform fees total $0 on Self-sown, $40 on GrownBy and $60 on Locally Grown. Passing a fee to customers changes who pays it, not the cost of the order.",
        terms,
      ],
    },
    {
      heading: "Which store would we choose?",
      bullets: [
        "For eggs, bread or vegetables paid in cash at pickup, try Self-sown. List the pickup window and share the stall link with regulars. Cash needs no card processor.",
        "For a farm that needs pick lists, packing lists or online SNAP/EBT, look at GrownBy Free. Check SNAP eligibility and setup requirements before announcing it to customers.",
        "For a farm seeking nearby shoppers and delivery pricing by distance, try Locally Grown. Check how many farms and customers use it in your area.",
      ],
    },
  ],
  actionSteps: [
    "List one box with its actual price, pickup time and location.",
    "Compare the total a shopper sees with the amount the farm receives.",
    "Check the packing list and pickup instructions before opening orders for the week.",
  ],
  faq: [
    fees,
    {
      q: "Is there a free alternative to Barn2Door?",
      a: "For direct orders, try a free store from Self-sown, GrownBy or Locally Grown. Before switching, test one pickup cycle with your real product sizes and check whether you need help migrating or planning delivery routes.",
    },
    {
      q: "Can I sell online without a commission?",
      a: "Self-sown requires no commission from either party. GrownBy charges 2% on online card and ACH payments. Locally Grown lists a 3% transaction fee. Card processing is separate from this comparison.",
    },
    {
      q: "What is ecommerce for farmers?",
      a: "It is a way for a farm to take orders and payment online, then hand off at pickup or delivery. A free stall lets regular customers preorder without a monthly platform bill.",
    },
    {
      q: "Is there a free online store for a small farm?",
      a: "Yes. Self-sown Free, GrownBy Free and Locally Grown all open for $0 a month. Self-sown requires no platform fee. GrownBy charges 2% on online card and ACH. Locally Grown lists 3%.",
    },
    {
      q: "Can a small farm take pickup orders without a monthly fee?",
      a: "Yes. Self-sown Free includes unlimited listings and direct payments. You can take pickup orders, including cash at pickup, without upgrading.",
    },
  ],
  related: [
    grown,
    local,
    { href: "/alternatives/barn2door", label: "Barn2Door alternatives" },
    localSource,
    planSource,
    grownSource,
  ],
};
export const freeFarmComparisons: Record<string, SeoPageContent> = {
  "locally-grown": {
    ...heading(local),
    kind: "vs",
    h1: "Self-sown vs Locally Grown for farm preorders",
    intro: [
      "Both stores cost $0 a month. Locally Grown charges 3% per transaction. Customers usually cover it, but the farm can choose to pay. Self-sown has no mandatory platform fee on either side.",
      basis,
    ],
    table: table(us, lg),
    bestIf: [
      {
        ifYou: "Best if you want $0 platform fees and your own stall",
        pick: "Self-sown Free",
      },
      {
        ifYou: "Best if you want delivery priced by the mile",
        pick: "Locally Grown",
      },
    ],
    sections: [
      {
        heading: "Who pays the $3 on a pickup order?",
        paragraphs: [
          "If a farm passes the Locally Grown fee to the buyer, a $100 basket becomes $103 before any other charges. If the farm absorbs the fee, it keeps $97 before processing. On Self-sown, the same basket stays at $100 before processing.",
          terms,
        ],
      },
      {
        heading: "When is Locally Grown worth it?",
        paragraphs: [
          "If you deliver to several towns, Locally Grown lets you set a flat delivery fee or price by the mile. Its nearby farm search can also help shoppers find your pickup points. Compare the time saved planning deliveries with the fees on a month of orders.",
        ],
      },
      {
        heading: "When would we use Self-sown?",
        paragraphs: [
          "If families already collect orders at your market booth, send them a stall link for preorders and take cash at pickup. You can also sell handmade soap alongside produce. Your listings are published on Nostr, an open network, so you can use them outside Self-sown.",
        ],
      },
    ],
    faq: [
      fees,
      {
        q: "Does Locally Grown always charge the customer?",
        a: "No. Locally Grown says customers typically pay the 3% marketplace fee but farms can absorb it. Ask for the applicable processing terms before estimating your net payout.",
      },
    ],
    related: [guide, grown, localSource],
  },
  grownby: {
    ...heading(grown),
    kind: "vs",
    h1: "Self-sown vs GrownBy Free for small farms",
    intro: [
      "GrownBy Free includes packing lists and pickup reminders. Its 2% co-op fee applies to online card and ACH payments. Self-sown Free charges no mandatory platform fee and lets you choose how customers pay.",
      basis,
    ],
    table: table(us, gb),
    bestIf: [
      {
        ifYou: "Best if you want $0 platform fees and your own stall",
        pick: "Self-sown Free",
      },
      {
        ifYou: "Best if you need pick lists and packing lists",
        pick: "GrownBy Free",
      },
    ],
    sections: [
      {
        heading: "How much of a $100 card sale reaches the farm?",
        paragraphs: [
          "GrownBy’s US Stripe example deducts $3.20 for processing (2.9% plus $0.30) and $2 for the cooperative. The farm receives $94.80 if it covers both. At that same illustrative processing rate, a Self-sown seller would receive $96.80.",
          terms,
        ],
      },
      {
        heading: "When should a farm choose GrownBy?",
        paragraphs: [
          "GrownBy is farmer-owned. Its free plan includes pick and pack lists, reminders and support for online SNAP/EBT for eligible farms. If you pack dozens of different bags for several pickup stops, try one week of orders to see how much sorting time those lists save.",
        ],
      },
      {
        heading: "When should a farm choose Self-sown?",
        paragraphs: [
          "For a farm stand taking orders from regular customers, you can offer cash at pickup or accept cards through your own account. You can sell produce and artisan goods together and keep portable product listings on Nostr.",
        ],
      },
    ],
    faq: [
      fees,
      {
        q: "Does GrownBy charge 2% on cash at pickup?",
        a: "No. GrownBy lists cash and checks as offline payments exempt from the co-op fee. For online card and ACH orders the farm can pass the 2% fee to customers.",
      },
    ],
    related: [guide, local, planSource, grownSource],
  },
};
