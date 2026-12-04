// Wedge corpus — MONTANA (MT). REVIEW STATUS: PENDING ATTORNEY REVIEW.
// Encoded on 2026-11-30 from the cited primary sources (Montana Code
// Annotated 2025 on mca.legmt.gov, Department of Livestock and DPHHS
// guidance, eCFR). Excerpts are verbatim from the cited text.
//
// Montana has TWO lawful paths for home-made food: the registered cottage
// food operation (MCA 50-50-116/117) and the Montana Local Food Choice Act
// (MCA 50-49-201 et seq.), which exempts direct, in-state sales of homemade
// food — including small-dairy raw milk — to an informed end consumer. Both
// paths are encoded for the direct channels; both prohibit store/wholesale
// and interstate sales. Effective dates are null where the session law's
// effective date was not read from the enrolled bill. The attorney reviewer
// must confirm every row.

import type { CorpusRule } from "../schema";
import { forChannels, oneChannel, type RuleTemplate } from "./expand";

const STATE = "MT";
const VERIFIED = "2026-11-30";

const MCA_50_50_116 =
  "https://mca.legmt.gov/bills/MCA/title_0500/chapter_0500/part_0010/section_0160/0500-0500-0010-0160.html";
const MCA_50_50_117 =
  "https://mca.legmt.gov/bills/mca/title_0500/chapter_0500/part_0010/section_0170/0500-0500-0010-0170.html";
const MCA_50_49_203 =
  "https://mca.legmt.gov/bills/mca/title_0500/chapter_0490/part_0020/section_0030/0500-0490-0020-0030.html";
const MCA_81_20_201 =
  "https://mca.legmt.gov/bills/MCA/title_0810/chapter_0200/part_0020/section_0010/0810-0200-0020-0010.html";
const DPHHS_COTTAGE_FAQ =
  "https://dphhs.mt.gov/assets/publichealth/FCS/CottageFood/cottagefoodfrequentlyaskedquestions2024.pdf";
const DOL_RAW_MILK_FAQ =
  "https://liv.mt.gov/_docs/ME/Milk/Raw-Milk-and-Montana-Local-Food-Choice-Act-rev-2026.pdf";
const DOL_EGG_SECTION =
  "https://liv.mt.gov/Meat-Milk-Inspection/Milk-and-Egg-Bureau/Egg-Section";
const DPHHS_EGG_GUIDANCE =
  "https://dphhs.mt.gov/assets/publichealth/FCS/SanitarianResourcePage/GuidanceDocuments/FarmEggGuidance.pdf";
const CFR_RAW_MILK =
  "https://www.ecfr.gov/current/title-21/chapter-I/subchapter-L/part-1240/section-1240.61";
const CFR_EGG =
  "https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-118/section-118.1";

// ---------------------------------------------------------------------------
// cottage_food — MCA 50-50-116/117 (registered cottage food operation) and
// MCA 50-49-203 (Montana Local Food Choice Act)
// ---------------------------------------------------------------------------

const cottageRegistration: RuleTemplate = {
  slug: "cottage-registration",
  decision: "conditional",
  summary:
    "A Montana cottage food operation must register with the local health authority in its county and package and label every product before sale; a registered operation is not a licensed retail food establishment.",
  citation_url: MCA_50_50_117,
  citation_title: "MCA 50-50-117 — Registration of cottage food operations",
  statute_excerpt:
    "A person in charge of a cottage food operation shall register with the local health authority in the county in which the person's domestic residence is located and pay a registration fee as provided in subsection (6).",
  conditions: [
    "Register with the county local health authority and pay the registration fee",
    "Only non-potentially hazardous foods (e.g. jams, jellies, dried fruit, dry mixes, baked goods) made in the registered area of the home",
    'Package and label each product, including the statement "Made in a home kitchen that is not subject to retail food establishment regulations or inspections." (MCA 50-50-116)',
  ],
  effective_date: null,
  last_verified_at: VERIFIED,
  tier: "statute_verified",
};

const localFoodChoice: RuleTemplate = {
  slug: "local-food-choice-act",
  decision: "conditional",
  summary:
    "Under the Montana Local Food Choice Act, homemade food may be sold without a license, permit, label, or inspection only directly from the producer to an informed end consumer, for home consumption, within Montana.",
  citation_url: MCA_50_49_203,
  citation_title:
    "MCA 50-49-203 — Montana Local Food Choice Act exemptions and transactions",
  statute_excerpt:
    "Transactions pursuant to this part: (a) must be directly between the producer and the informed end consumer; (b) must be only for home consumption or consumption at a traditional community social event; (c) must occur only in this state and may not involve interstate commerce;",
  conditions: [
    "Sale must be directly between the producer and the informed end consumer",
    "The consumer must be told the food has not been licensed, permitted, certified, packaged, labeled, or inspected",
    "Food may not include meat processed by a third party (poultry under the 1,000-bird exemption excepted)",
  ],
  effective_date: null,
  last_verified_at: VERIFIED,
  tier: "statute_verified",
};

const cottageFood: CorpusRule[] = [
  ...forChannels(
    ["farmers_market", "on_farm"],
    STATE,
    "cottage_food",
    cottageRegistration
  ),
  ...forChannels(
    ["farmers_market", "on_farm", "online_intrastate"],
    STATE,
    "cottage_food",
    localFoodChoice
  ),
  oneChannel("online_intrastate", STATE, "cottage_food", {
    slug: "cottage-face-to-face-only",
    decision: "conditional",
    summary:
      "A Montana cottage food operator may advertise and take orders online or by phone, but the sale itself must be face to face; shipping or third-party delivery is not allowed.",
    citation_url: DPHHS_COTTAGE_FAQ,
    citation_title: "Montana DPHHS — Cottage Food Frequently Asked Questions",
    statute_excerpt:
      "A cottage food operator may advertise and coordinate the sale of their approved products via the internet, social media, other electronic communications, or phone. However, it must be a face-to-face sale to the consumer.",
    conditions: [
      "Hand-off must be face to face with the consumer",
      "No USPS, UPS, FedEx, courier, or marketplace fulfillment",
    ],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "agency_guidance",
  }),
  ...forChannels(["retail", "wholesale"], STATE, "cottage_food", {
    slug: "consignment-retail-prohibited",
    decision: "prohibited",
    summary:
      "Montana prohibits providing cottage food products by consignment, including at a retail food establishment or through a wholesale establishment.",
    citation_url: MCA_50_50_116,
    citation_title:
      "MCA 50-50-116 — Conditions for cottage food operation exemption",
    statute_excerpt:
      "Providing cottage food products by consignment, including at a retail food establishment or through a wholesale establishment, is prohibited.",
    conditions: [],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "statute_verified",
  }),
  ...forChannels(["retail", "wholesale"], STATE, "cottage_food", {
    slug: "local-food-choice-not-in-retail",
    decision: "prohibited",
    summary:
      "Homemade food sold under the Montana Local Food Choice Act may not be sold or used in a retail food establishment unless it has been licensed, permitted, labeled, and inspected as required by law.",
    citation_url: MCA_50_49_203,
    citation_title:
      "MCA 50-49-203 — Montana Local Food Choice Act exemptions and transactions",
    statute_excerpt:
      "homemade food may not be sold or used in a retail food establishment, as defined in 50-50-102, unless the food has been licensed, permitted, certified, packaged, labeled, and inspected as required by law.",
    conditions: [],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "statute_verified",
  }),
  oneChannel("online_interstate", STATE, "cottage_food", {
    slug: "interstate-prohibited",
    decision: "prohibited",
    summary:
      "Montana Local Food Choice Act sales must occur only in Montana and may not involve interstate commerce, and registered cottage food may not be shipped by mail or carrier.",
    citation_url: MCA_50_49_203,
    citation_title:
      "MCA 50-49-203 — Montana Local Food Choice Act exemptions and transactions",
    statute_excerpt:
      "must occur only in this state and may not involve interstate commerce;",
    conditions: [],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "statute_verified",
  }),
  oneChannel("online_interstate", STATE, "cottage_food", {
    slug: "cottage-no-shipping",
    decision: "prohibited",
    summary:
      "Montana cottage food sales must be face to face; mailing or shipping through USPS, UPS, FedEx, or online marketplaces is not allowed.",
    citation_url: DPHHS_COTTAGE_FAQ,
    citation_title: "Montana DPHHS — Cottage Food Frequently Asked Questions",
    statute_excerpt:
      "Third party delivery services such as motorized or bike courier, USPS, UPS, FedEx, or any other mailing or shipping firm is not allowed.",
    conditions: [],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "agency_guidance",
  }),
];

// ---------------------------------------------------------------------------
// raw_milk — Montana Local Food Choice Act small-dairy sales (MCA 50-49-203)
// + 21 CFR 1240.61 (interstate)
// ---------------------------------------------------------------------------

const smallDairy: RuleTemplate = {
  slug: "small-dairy-mlfca",
  decision: "conditional",
  summary:
    "A Montana small dairy may sell raw milk or cream without a license directly to an informed end consumer in Montana, provided it meets the Local Food Choice Act testing and record-keeping requirements.",
  citation_url: MCA_50_49_203,
  citation_title:
    "MCA 50-49-203 — Montana Local Food Choice Act exemptions and transactions",
  statute_excerpt:
    "A small dairy shall: (a) sample, test, or retest every 6 months for standard plate count, coliform count, and somatic cell count of milk or cream sold as homemade food pursuant to this part; (b) sample, test, or retest every year for brucellosis for every lactating cow, lactating goat, or lactating sheep that is part of the small dairy; and (c) maintain records for 2 years of all previous samples, tests, or retests,",
  conditions: [
    "Small dairy only: no more than 5 lactating cows, 10 lactating goats, or 10 lactating sheep (MCA 81-21-101)",
    "Sale directly to an informed end consumer, for home consumption, within Montana",
    "Milk tested every 6 months (standard plate count, coliform, somatic cell); animals tested yearly for brucellosis; records kept 2 years",
  ],
  effective_date: null,
  last_verified_at: VERIFIED,
  tier: "statute_verified",
};

const rawMilk: CorpusRule[] = [
  ...forChannels(["on_farm", "farmers_market"], STATE, "raw_milk", smallDairy),
  oneChannel("farmers_market", STATE, "raw_milk", {
    slug: "farmers-market-allowed",
    decision: "conditional",
    summary:
      "The Department of Livestock says small-dairy raw milk sales are allowed at a traditional community social event, which includes farmers markets, though each market may set its own vendor rules.",
    citation_url: DOL_RAW_MILK_FAQ,
    citation_title:
      "Montana Department of Livestock — Raw Milk and Montana Local Food Choice Act FAQ",
    statute_excerpt:
      "The MLFCA allows for sales at a “traditional community social event” 50-49-202 (7) MCA which includes farmer’s markets. However, many markets have their own boards who approve vendors.",
    conditions: ["The market's own vendor approval rules also apply"],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "agency_guidance",
  }),
  oneChannel("online_intrastate", STATE, "raw_milk", {
    slug: "delivery-route-in-state",
    decision: "conditional",
    summary:
      "A Montana small dairy or its designated agent may run a delivery route, but deliveries must go to an informed end consumer, for home consumption, and only within Montana.",
    citation_url: DOL_RAW_MILK_FAQ,
    citation_title:
      "Montana Department of Livestock — Raw Milk and Montana Local Food Choice Act FAQ",
    statute_excerpt:
      "Yes. The “small dairy” owner or a designated agent may have a delivery route. However, the delivery must be to an “informed end consumer”. The milk or cream delivered must only be for home consumption and must occur only in Montana.",
    conditions: [
      "Delivery by the small dairy owner or a designated agent to an informed end consumer",
      "Small-dairy testing and record-keeping requirements of MCA 50-49-203(8) still apply",
    ],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "agency_guidance",
  }),
  ...forChannels(["retail", "wholesale"], STATE, "raw_milk", {
    slug: "no-retail-or-wholesale",
    decision: "prohibited",
    summary:
      "Montana small-dairy raw milk may not be sold to cafes, restaurants, stores, or other licensed retail or wholesale establishments, because they are not informed end consumers.",
    citation_url: DOL_RAW_MILK_FAQ,
    citation_title:
      "Montana Department of Livestock — Raw Milk and Montana Local Food Choice Act FAQ",
    statute_excerpt:
      "No. A café, restaurant, coffee kiosk, etc. are licensed retail food establishments. Any sales by a “small dairy” or their designated agent must be to an “informed end consumer”. Retail or wholesale establishments licensed with Montana Department of Public Health do not meet the definition of an “informed end consumer”",
    conditions: [],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "agency_guidance",
  }),
  oneChannel("online_interstate", STATE, "raw_milk", {
    slug: "interstate-prohibited",
    decision: "prohibited",
    summary:
      "Federal law prohibits delivering, selling, or distributing raw milk in final package form for direct human consumption in interstate commerce; Montana Local Food Choice Act sales are also limited to Montana.",
    citation_url: CFR_RAW_MILK,
    citation_title:
      "21 CFR 1240.61 — Mandatory pasteurization for milk in interstate commerce",
    statute_excerpt:
      "No person shall cause to be delivered into interstate commerce or shall sell, otherwise distribute, or hold for sale or other distribution after shipment in interstate commerce any milk or milk product in final package form for direct human consumption unless the product has been pasteurized or is made from dairy ingredients (milk or milk products) that have all been pasteurized, except where alternative procedures to pasteurization are provided for by regulation, such as in part 133 of this chapter for curing of certain cheese varieties.",
    conditions: [
      "MCA 50-49-203(2)(c) independently limits Local Food Choice Act sales to Montana",
    ],
    effective_date: "1987-09-09",
    last_verified_at: VERIFIED,
    tier: "statute_verified",
  }),
];

// ---------------------------------------------------------------------------
// eggs — MCA 81-20-201 (dealer/grader licenses) + Department of Livestock and
// DPHHS guidance
// ---------------------------------------------------------------------------

const eggDirect: RuleTemplate = {
  slug: "direct-sale-no-license",
  decision: "conditional",
  summary:
    "A Montana farm with 3,000 or fewer laying hens selling eggs directly to consumers needs no DPHHS license, Department of Livestock inspection, or grading, but the eggs must be kept at 45°F or lower.",
  citation_url: DPHHS_EGG_GUIDANCE,
  citation_title: "Montana DPHHS — Guidance for Selling Farm Fresh Eggs",
  statute_excerpt:
    "If farm has 3,000 laying hens or fewer, no license is required from DPHHS, inspection from Department of Livestock is not required, and egg grading is not required.",
  conditions: [
    "3,000 or fewer laying hens",
    "Eggs stored at 45°F or lower; cartons clean and eggs clean and free of cracks",
    "No reuse of cartons carrying another firm's information",
  ],
  effective_date: null,
  last_verified_at: VERIFIED,
  tier: "agency_guidance",
};

const eggGradingLicense: RuleTemplate = {
  slug: "grading-license",
  decision: "conditional",
  summary:
    "Selling eggs to a grocery store, cafe, or other retailer in Montana requires an egg grading license from the Department of Livestock.",
  citation_url: DOL_EGG_SECTION,
  citation_title: "Montana Department of Livestock — Egg Section",
  statute_excerpt:
    "If, however, you want to sell your eggs at retail (i.e., a grocery store, cafe, etc.) then you need an egg grading license.",
  conditions: [
    "Department of Livestock egg grading license, licensing inspection, and candling test",
    "Retailers accept only eggs graded B or better, clean and unbroken, received at 45°F (DPHHS guidance)",
  ],
  effective_date: null,
  last_verified_at: VERIFIED,
  tier: "agency_guidance",
};

const eggs: CorpusRule[] = [
  ...forChannels(["farmers_market", "on_farm"], STATE, "eggs", eggDirect),
  oneChannel("on_farm", STATE, "eggs", {
    slug: "own-flock-dealer-exemption",
    decision: "allowed",
    summary:
      "A person selling eggs mostly produced by their own flock is exempt from Montana's wholesale egg dealer license.",
    citation_url: MCA_81_20_201,
    citation_title:
      "MCA 81-20-201 — Wholesale egg dealer's and egg grader's licenses; exemptions",
    statute_excerpt:
      "A person buying, selling, or dealing in eggs, a major portion of which are produced by the person's own fowl or in amounts less than an average of 25 cases a month over a 12-month period, is exempt from the requirements of this section.",
    conditions: [],
    effective_date: null,
    last_verified_at: VERIFIED,
    tier: "statute_verified",
  }),
  ...forChannels(["retail", "wholesale"], STATE, "eggs", eggGradingLicense),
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

export const montanaRules: CorpusRule[] = [...cottageFood, ...rawMilk, ...eggs];
