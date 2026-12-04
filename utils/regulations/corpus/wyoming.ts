// Wedge corpus — WYOMING (WY). REVIEW STATUS: PENDING ATTORNEY REVIEW.
// Encoded on 2026-11-30 from the cited primary sources (W.S. 11-49-103, the
// Wyoming Food Freedom Act, read from the 2025 Wyoming Statutes; Wyoming
// Department of Agriculture WFFA FAQ revised 09/10/24; eCFR). Excerpts are
// verbatim from the cited text. WFFA statute rows carry 2023-07-01, the date
// the WDA FAQ gives for the current version of the Act.
//
// The WFFA covers cottage food, raw milk, and eggs alike: direct, in-state
// sales to an informed end consumer are exempt from state licensing, and
// eggs, dairy, and non-potentially-hazardous foods may also be sold through a
// third-party retail shop under extra labeling rules. Wholesale (sale for
// resale) and herd shares are deliberately NOT encoded: the Act's animal-share
// section (W.S. 11-49-104) covers meat only, so those questions answer
// "unknown" with the agency contact. The attorney reviewer must confirm
// every row.

import type { CorpusRule } from "../schema";
import { forChannels, oneChannel, type RuleTemplate } from "./expand";

const STATE = "WY";
const VERIFIED = "2026-11-30";
const WFFA_EFFECTIVE = "2023-07-01";

const WS_11_49_103 =
  "https://law.justia.com/codes/wyoming/title-11/chapter-49/section-11-49-103/";
const WDA_WFFA_FAQ =
  "https://agriculture.wy.gov/corecode/uploads/document6/uploaded_pdfs/corecode/wffa%209.10_937.pdf";
const CFR_RAW_MILK =
  "https://www.ecfr.gov/current/title-21/chapter-I/subchapter-L/part-1240/section-1240.61";
const CFR_EGG =
  "https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-118/section-118.1";

const WFFA_TITLE =
  "W.S. 11-49-103 — Wyoming Food Freedom Act; purpose; exemptions; assumption of risk";
const WDA_FAQ_TITLE =
  "Wyoming Department of Agriculture — Wyoming Food Freedom Act FAQ";

// Shared WFFA direct-sale rule, stamped per category so each row's summary
// names its product.
function wffaDirect(product: string): RuleTemplate {
  return {
    slug: "wffa-direct-sale",
    decision: "conditional",
    summary: `Under the Wyoming Food Freedom Act, ${product} sold directly to an informed end consumer within Wyoming is exempt from state licensing, permitting, inspection, packaging, and labeling requirements.`,
    citation_url: WS_11_49_103,
    citation_title: WFFA_TITLE,
    statute_excerpt:
      "Unless otherwise provided in this section, homemade food products produced, sold and consumed in compliance with the Wyoming Food Freedom Act shall be exempt from state licensure, permitting, inspection, packaging and labeling requirements.",
    conditions: [
      "The consumer must be told the food is not certified, labeled, licensed, packaged, regulated or inspected",
      "Sale occurs only in Wyoming and does not involve interstate commerce",
      "Sales only at farmers markets, farms, ranches, the producer's home or office, or a location the producer and consumer agree to",
    ],
    effective_date: WFFA_EFFECTIVE,
    last_verified_at: VERIFIED,
    tier: "statute_verified",
  };
}

const wffaInStateOnline: RuleTemplate = {
  slug: "internet-in-state-delivery",
  decision: "conditional",
  summary:
    "The Wyoming Department of Agriculture says Food Freedom Act producers may sell over the internet, but only for delivery within Wyoming.",
  citation_url: WDA_WFFA_FAQ,
  citation_title: WDA_FAQ_TITLE,
  statute_excerpt:
    "Can a home producer do internet sales under this Act? a. Yes, but only for delivery within Wyoming.",
  conditions: ["Delivery only within Wyoming, to an informed end consumer"],
  effective_date: null,
  last_verified_at: VERIFIED,
  tier: "agency_guidance",
};

const wffaThirdPartyRetail: RuleTemplate = {
  slug: "third-party-retail",
  decision: "conditional",
  summary:
    "Under the Wyoming Food Freedom Act, eggs, dairy products, and non-potentially hazardous homemade foods may be sold by a third-party vendor such as a retail shop or grocery store, if the sale complies with the Act.",
  citation_url: WS_11_49_103,
  citation_title: WFFA_TITLE,
  statute_excerpt:
    "The seller of eggs, dairy products or a homemade food product consisting of non-potentially hazardous food may be the producer of the item, a designated agent of the producer or a third party vendor including a retail shop or grocery store as long as the sale is made in compliance with this act.",
  conditions: [
    "The retail seller must inform the consumer and display a sign that the homemade food has not been inspected",
    'Non-potentially hazardous food and dairy kept off shelves holding food from licensed establishments and labeled "this food was made in a home kitchen, is not regulated or inspected and may contain allergens"',
    "Not sold or used in a commercial food establishment",
  ],
  effective_date: WFFA_EFFECTIVE,
  last_verified_at: VERIFIED,
  tier: "statute_verified",
};

const wffaNoInterstate: RuleTemplate = {
  slug: "wffa-in-state-only",
  decision: "prohibited",
  summary:
    "Wyoming Food Freedom Act transactions must occur only in Wyoming and may not involve interstate commerce, so products made under the Act cannot be shipped to other states.",
  citation_url: WDA_WFFA_FAQ,
  citation_title: WDA_FAQ_TITLE,
  statute_excerpt:
    "Can any of the products be shipped interstate? a. No. Transactions under this Act shall only occur in Wyoming.",
  conditions: [],
  effective_date: null,
  last_verified_at: VERIFIED,
  tier: "agency_guidance",
};

// ---------------------------------------------------------------------------
// cottage_food — Wyoming Food Freedom Act
// ---------------------------------------------------------------------------

const cottageFood: CorpusRule[] = [
  ...forChannels(
    ["farmers_market", "on_farm"],
    STATE,
    "cottage_food",
    wffaDirect("homemade food")
  ),
  oneChannel("online_intrastate", STATE, "cottage_food", wffaInStateOnline),
  oneChannel("retail", STATE, "cottage_food", wffaThirdPartyRetail),
  oneChannel("online_interstate", STATE, "cottage_food", wffaNoInterstate),
];

// ---------------------------------------------------------------------------
// raw_milk — Wyoming Food Freedom Act + 21 CFR 1240.61 (interstate)
// ---------------------------------------------------------------------------

const rawMilk: CorpusRule[] = [
  ...forChannels(
    ["farmers_market", "on_farm"],
    STATE,
    "raw_milk",
    wffaDirect("raw milk")
  ),
  oneChannel("on_farm", STATE, "raw_milk", {
    slug: "raw-milk-allowed-faq",
    decision: "conditional",
    summary:
      "The Wyoming Department of Agriculture confirms the Food Freedom Act allows the sale of raw milk and products made from raw milk to an informed end consumer.",
    citation_url: WDA_WFFA_FAQ,
    citation_title: WDA_FAQ_TITLE,
    statute_excerpt:
      "Does this Act allow the sale of raw milk and products made from raw milk? a. Yes.",
    conditions: [
      "Sale must comply with the Act: informed end consumer, in Wyoming only",
    ],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "agency_guidance",
  }),
  oneChannel("online_intrastate", STATE, "raw_milk", wffaInStateOnline),
  oneChannel("retail", STATE, "raw_milk", wffaThirdPartyRetail),
  oneChannel("online_interstate", STATE, "raw_milk", {
    slug: "interstate-prohibited",
    decision: "prohibited",
    summary:
      "Federal law prohibits delivering, selling, or distributing raw milk in final package form for direct human consumption in interstate commerce; Wyoming Food Freedom Act sales are also limited to Wyoming.",
    citation_url: CFR_RAW_MILK,
    citation_title:
      "21 CFR 1240.61 — Mandatory pasteurization for milk in interstate commerce",
    statute_excerpt:
      "No person shall cause to be delivered into interstate commerce or shall sell, otherwise distribute, or hold for sale or other distribution after shipment in interstate commerce any milk or milk product in final package form for direct human consumption unless the product has been pasteurized or is made from dairy ingredients (milk or milk products) that have all been pasteurized, except where alternative procedures to pasteurization are provided for by regulation, such as in part 133 of this chapter for curing of certain cheese varieties.",
    conditions: [
      "W.S. 11-49-103(c)(iii)-(iv) independently limits Food Freedom Act sales to Wyoming",
    ],
    effective_date: "1987-09-09",
    last_verified_at: VERIFIED,
    tier: "statute_verified",
  }),
];

// ---------------------------------------------------------------------------
// eggs — Wyoming Food Freedom Act + WDA guidance on ungraded eggs + 21 CFR 118
// ---------------------------------------------------------------------------

const eggs: CorpusRule[] = [
  ...forChannels(
    ["farmers_market", "on_farm"],
    STATE,
    "eggs",
    wffaDirect("eggs")
  ),
  ...forChannels(["farmers_market", "on_farm", "retail"], STATE, "eggs", {
    slug: "ungraded-eggs-handling",
    decision: "conditional",
    summary:
      'Ungraded eggs may be sold in Wyoming, but they must be clean and refrigerated, and cartons should carry the producer\'s name and address, a pack date, "ungraded," and "keep refrigerated."',
    citation_url: WDA_WFFA_FAQ,
    citation_title: WDA_FAQ_TITLE,
    statute_excerpt:
      "Sales of ungraded eggs was and remains legal. Eggs must be clean and refrigerated.",
    conditions: [
      "Eggs clean and refrigerated",
      "Reused cartons must have all prior labeling marked out",
      'Carton labeled with producer name and address, packaging date, "ungraded" and "keep refrigerated"',
    ],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "agency_guidance",
  }),
  oneChannel("online_intrastate", STATE, "eggs", wffaInStateOnline),
  oneChannel("retail", STATE, "eggs", wffaThirdPartyRetail),
  oneChannel("online_interstate", STATE, "eggs", {
    slug: "wffa-exemption-in-state-only",
    decision: "conditional",
    summary:
      "The Wyoming Food Freedom Act exemption does not cover shipping to other states; interstate egg sales fall under the ordinary state and federal egg rules instead.",
    citation_url: WDA_WFFA_FAQ,
    citation_title: WDA_FAQ_TITLE,
    statute_excerpt:
      "Can any of the products be shipped interstate? a. No. Transactions under this Act shall only occur in Wyoming.",
    conditions: [
      "Interstate egg sales cannot rely on the Food Freedom Act exemption",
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

export const wyomingRules: CorpusRule[] = [...cottageFood, ...rawMilk, ...eggs];
