// Wedge corpus — NEVADA (NV). REVIEW STATUS: PENDING ATTORNEY REVIEW.
// Encoded on 2026-11-30 from the cited primary sources (NRS 580.600 and NRS
// 584.207-.208 read from the Nevada Legislature's NRS pages, Southern Nevada
// Health District and Nevada Department of Agriculture guidance, eCFR).
// Excerpts are verbatim from the cited text.
//
// Time-sensitive: NRS 580.600 (which replaced NRS 446.866) is marked
// "[Effective through June 30, 2027.]" — on July 1, 2027 the cottage food
// program moves to the Nevada Department of Agriculture under NRS
// 585.700-.770 (AB 352). These rows must be re-encoded before that date.
// The gross-sales cap is adjusted by the Department each fiscal year
// beginning 2026-2027, so the $100,000 figure comes from SNHD guidance and
// must be re-checked. Herd shares and raw-milk online/wholesale sales are not
// addressed by any source read, so those questions answer "unknown". The
// attorney reviewer must confirm every row.

import type { CorpusRule } from "../schema";
import { forChannels, oneChannel, type RuleTemplate } from "./expand";

const STATE = "NV";
const VERIFIED = "2026-11-30";

const NRS_580 = "https://www.leg.state.nv.us/NRS/NRS-580.html";
const NRS_584 = "https://www.leg.state.nv.us/NRS/NRS-584.html";
const SNHD_COTTAGE_FAQ =
  "https://www.southernnevadahealthdistrict.org/permits-and-regulations/cottage-food-operations/cottage-food-faq";
const NDA_EGG_GUIDELINES =
  "https://agri.nv.gov/uploadedFiles/agrinvgov/Content/Plant/Producer_Certification/Docs/Guidelines%20for%20Sale_2015.pdf";
const NDA_CAGE_FREE =
  "https://agri.nv.gov/Plant/Producer_Certification/Cage-free_requirements";
const CFR_RAW_MILK =
  "https://www.ecfr.gov/current/title-21/chapter-I/subchapter-L/part-1240/section-1240.61";
const CFR_EGG =
  "https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-118/section-118.1";

const NRS_580_600_TITLE =
  "NRS 580.600 — Cottage food operations: exemption, registration, inspection (effective through June 30, 2027)";
const SNHD_TITLE = "Southern Nevada Health District — Cottage Food FAQ";

// ---------------------------------------------------------------------------
// cottage_food — NRS 580.600 (formerly NRS 446.866)
// ---------------------------------------------------------------------------

const cottageInPerson: RuleTemplate = {
  slug: "registered-in-person-sale",
  decision: "conditional",
  summary:
    "A registered Nevada cottage food operation may sell approved foods in person at its home or at a licensed farmers' market, flea market, swap meet, church bazaar, garage sale, or craft fair, directly to the consumer.",
  citation_url: NRS_580,
  citation_title: NRS_580_600_TITLE,
  statute_excerpt:
    "Sold on the private property of the natural person who manufactures or prepares the food item or at a location where the natural person who manufactures or prepares the food item sells the food item directly to a consumer, including, without limitation, a farmers’ market licensed pursuant to chapter 244 or 268 of NRS, flea market, swap meet, church bazaar, garage sale or craft fair, by means of an in-person transaction that does not involve selling the food item by telephone or via the Internet;",
  conditions: [
    "Register with the food safety authority before selling (SNHD in Clark County; other local health authorities or the Nevada Department of Agriculture elsewhere)",
    "Only listed foods made in the operator's home kitchen (nuts, candies, jams/jellies/preserves, vinegars, dry herbs, dried fruit, cereals/granola, popcorn, non-potentially-hazardous baked goods)",
    'Prepackaged and labeled to federal standards plus "MADE IN A COTTAGE FOOD OPERATION THAT IS NOT SUBJECT TO GOVERNMENT FOOD SAFETY INSPECTION"',
    "Sold to a natural person for their own consumption, not for resale",
  ],
  effective_date: null,
  last_verified_at: VERIFIED,
  tier: "statute_verified",
};

const cottageSalesCap: RuleTemplate = {
  slug: "gross-sales-cap",
  decision: "conditional",
  summary:
    "Southern Nevada Health District guidance says Nevada limits a cottage food operation's gross food sales to no more than $100,000 per calendar year; the statute directs the cap to be adjusted each fiscal year beginning 2026-2027.",
  citation_url: SNHD_COTTAGE_FAQ,
  citation_title: SNHD_TITLE,
  statute_excerpt:
    "The Nevada Legislature [NRS 580.600.7(a)] limited the gross food sales of cottage foods to no more than $100,000 per calendar year.",
  conditions: [
    "Gross sales (before any deductions) within the annual cap",
    "Cap is adjusted yearly from fiscal year 2026-2027 — confirm the current figure with the registering authority",
  ],
  effective_date: null,
  last_verified_at: VERIFIED,
  tier: "agency_guidance",
};

const cottageFood: CorpusRule[] = [
  ...forChannels(
    ["farmers_market", "on_farm"],
    STATE,
    "cottage_food",
    cottageInPerson
  ),
  ...forChannels(
    ["farmers_market", "on_farm"],
    STATE,
    "cottage_food",
    cottageSalesCap
  ),
  // NOTE for reviewer: SNHD guidance says customers may order by phone or
  // internet for in-person delivery by the operator, while the statute
  // excludes sales "by telephone or via the Internet". Encoded fail-closed
  // as prohibited from the statute text; flagged in the review packet.
  ...forChannels(
    ["online_intrastate", "online_interstate"],
    STATE,
    "cottage_food",
    {
      slug: "no-phone-or-internet-sales",
      decision: "prohibited",
      summary:
        "Nevada's cottage food exemption covers only in-person sales that do not involve selling by telephone or via the internet, so online sales and shipping are outside it.",
      citation_url: NRS_580,
      citation_title: NRS_580_600_TITLE,
      statute_excerpt:
        "by means of an in-person transaction that does not involve selling the food item by telephone or via the Internet;",
      conditions: [],
      effective_date: null,
      last_verified_at: VERIFIED,
      tier: "statute_verified",
    }
  ),
  ...forChannels(["retail", "wholesale"], STATE, "cottage_food", {
    slug: "no-resale",
    decision: "prohibited",
    summary:
      "Nevada cottage food cannot be sold by consignment, to a wholesaler, or to a permitted food establishment; it must be sold to a person for their own consumption.",
    citation_url: SNHD_COTTAGE_FAQ,
    citation_title: SNHD_TITLE,
    statute_excerpt:
      "Cottage food cannot be sold by consignment, to a wholesaler, or to a permitted food establishment.",
    conditions: [],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "agency_guidance",
  }),
];

// ---------------------------------------------------------------------------
// raw_milk — NRS 584.207-.208 (certified raw milk) + 21 CFR 1240.61
// ---------------------------------------------------------------------------

const certifiedRawMilk: RuleTemplate = {
  slug: "certified-raw-milk",
  decision: "conditional",
  summary:
    "Nevada allows raw milk to be sold only as certified raw milk: it must be certified by the county milk commission of the county where it was produced and meet cooling and bacteria limits.",
  citation_url: NRS_584,
  citation_title: "NRS 584.208 — Certified raw milk: conditions governing sale",
  statute_excerpt:
    "Certified raw milk and products made from it may be sold if the milk has been: (a) Cooled to 45 degrees Fahrenheit or less immediately after being drawn from the cow or goat and maintained at or below that temperature until it is delivered to the consumer, at which time it may not contain more than 10 coliform bacteria per milliliter or more than 10,000 bacteria per milliliter; and (b) Certified by the county milk commission of the county in which it was produced.",
  conditions: [
    "Certification by the county milk commission of the county where the milk is produced (NRS 584.207 requires the county to appoint one)",
    "Cooled to 45°F or less and kept there until delivery; no more than 10 coliform and 10,000 bacteria per milliliter",
    "Handlers need a physical examination before employment and every 3 months",
  ],
  effective_date: null,
  last_verified_at: VERIFIED,
  tier: "statute_verified",
};

const rawMilk: CorpusRule[] = [
  ...forChannels(
    ["on_farm", "farmers_market", "retail"],
    STATE,
    "raw_milk",
    certifiedRawMilk
  ),
  oneChannel("online_interstate", STATE, "raw_milk", {
    slug: "interstate-prohibited",
    decision: "prohibited",
    summary:
      "Federal law prohibits delivering, selling, or distributing raw milk in final package form for direct human consumption in interstate commerce.",
    citation_url: CFR_RAW_MILK,
    citation_title:
      "21 CFR 1240.61 — Mandatory pasteurization for milk in interstate commerce",
    statute_excerpt:
      "No person shall cause to be delivered into interstate commerce or shall sell, otherwise distribute, or hold for sale or other distribution after shipment in interstate commerce any milk or milk product in final package form for direct human consumption unless the product has been pasteurized or is made from dairy ingredients (milk or milk products) that have all been pasteurized, except where alternative procedures to pasteurization are provided for by regulation, such as in part 133 of this chapter for curing of certain cheese varieties.",
    conditions: [],
    effective_date: "1987-09-09",
    last_verified_at: VERIFIED,
    tier: "statute_verified",
  }),
];

// ---------------------------------------------------------------------------
// eggs — NDA producer certificate + grading/labeling (NRS 583.110-.210)
// ---------------------------------------------------------------------------

const eggProducerCertificate: RuleTemplate = {
  slug: "producer-certificate",
  decision: "conditional",
  summary:
    "Nevada farmers selling shell eggs in the state must obtain a Producer Certificate from the Nevada Department of Agriculture each year, which includes an inspection.",
  citation_url: NDA_CAGE_FREE,
  citation_title:
    "Nevada Department of Agriculture — Cage-free requirements to sell eggs & egg products in Nevada",
  statute_excerpt:
    "Farmers located in Nevada who are selling shell eggs and egg products within the state are required to annually obtain a Producer Certificate from the NDA. This process includes an inspection to validate compliance.",
  conditions: [
    "Annual NDA Producer Certificate with on-farm inspection",
    "Eggs must meet at least Grade A and be labeled with grade, size, producer name and address, and the FDA safe handling statement (NRS 583.110-583.210)",
    "Kept at 45°F or less, including at farmers markets",
  ],
  effective_date: null,
  last_verified_at: VERIFIED,
  tier: "agency_guidance",
};

const eggs: CorpusRule[] = [
  ...forChannels(
    ["farmers_market", "on_farm", "retail", "wholesale"],
    STATE,
    "eggs",
    eggProducerCertificate
  ),
  ...forChannels(["farmers_market", "retail", "wholesale"], STATE, "eggs", {
    slug: "certificate-for-off-farm-sales",
    decision: "conditional",
    summary:
      "Nevada's egg guidelines say a valid producer certificate is required to sell eggs at farmers markets, wholesale, or to retail stores and restaurants, and eggs sold in Nevada must be Grade AA or A.",
    citation_url: NDA_EGG_GUIDELINES,
    citation_title:
      "Nevada Department of Agriculture — Shell Egg Producer Guidelines for Off-Farm Sales",
    statute_excerpt:
      "A valid producer certificate for eggs is required by state and county health regulations to sell in farmers markets, wholesale or to retail stores and restaurants.",
    conditions: [
      "Grade AA or A only; Grade B eggs cannot be sold",
      "Sales to retail stores or restaurants need an invoice naming the egg source",
    ],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "agency_guidance",
  }),
  oneChannel("online_interstate", STATE, "eggs", {
    slug: "fda-egg-rule",
    decision: "conditional",
    summary:
      "Federally, shell-egg producers with 3,000 or more laying hens who do not sell all eggs directly to consumers are covered by the FDA egg safety rule (SE prevention, testing, refrigeration, registration) when shipping in interstate commerce.",
    citation_url: CFR_EGG,
    citation_title:
      "21 CFR 118.1 — Persons covered by the shell egg safety rule",
    statute_excerpt:
      "If you are a shell egg producer with 3,000 or more laying hens at a particular farm that does not sell all of your eggs directly to consumers and that produces shell eggs for the table market, you are covered by some or all of the requirements in this part",
    conditions: [
      "Farms with 3,000+ laying hens shipping interstate must register with FDA and comply with 21 CFR part 118 (Salmonella Enteritidis prevention measures, environmental and egg testing, refrigeration)",
    ],
    effective_date: "2009-09-08",
    last_verified_at: VERIFIED,
    tier: "statute_verified",
  }),
];

export const nevadaRules: CorpusRule[] = [...cottageFood, ...rawMilk, ...eggs];
