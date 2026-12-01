// The golden Q&A DATA — kept free of runtime imports (types only) so the
// launch gate below can be evaluated by the API route AND the chat page
// without dragging the engine/explainer/model stack into the browser bundle.
// The eval harness and comparator live in ./golden-answers (server/test side).
//
// LAUNCH GATE: the chat stays closed until every case is attorney-approved —
// docs/regulations-attorney-review.md records sign-off; the plan's P0 trust
// gates make this blocking, not advisory.

import type { ConfidenceTier, RuleDecision } from "./schema";

export interface GoldenReview {
  status: "pending_attorney_review" | "approved";
  // Reviewer identity + date are null until sign-off; an "approved" case
  // with no reviewer is invalid (guarded in the eval test).
  reviewer: string | null;
  reviewedAt: string | null;
}

export interface GoldenCase {
  id: string;
  question: string;
  expect: {
    status: "answered" | "clarify" | "unknown";
    decision?: RuleDecision;
    tier?: ConfidenceTier;
    // Substrings that must appear in the served message (drawn from the
    // matrix's conditions/excerpts) and in the citation URLs.
    messageIncludes?: string[];
    citationUrlIncludes?: string[];
  };
  // Which matrix rows this golden answer comes from, so a reviewer can
  // check the expectation against the source data.
  sourceMatrix: string;
  review: GoldenReview;
}

const PENDING: GoldenReview = {
  status: "pending_attorney_review",
  reviewer: null,
  reviewedAt: null,
};

export const GOLDEN_CASES: GoldenCase[] = [
  // ---- Washington × cottage food ----
  {
    id: "wa-cottage-food-farmers-market",
    question: "Can I sell jam at a farmers market in Washington?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["is allowed only under conditions", "$35,000"],
      citationUrlIncludes: ["69.22.050", "69.22.020"],
    },
    sourceMatrix: "WA cottage_food matrix — RCW 69.22 (.050 cap, .020 permit)",
    review: PENDING,
  },
  {
    id: "wa-cottage-food-interstate",
    question: "Can I ship my jam to other states from Washington?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "statute_verified",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["69.22.020"],
    },
    sourceMatrix:
      "WA cottage_food matrix — RCW 69.22.020(4) internet/mail-order ban",
    review: PENDING,
  },
  // ---- Washington × raw milk ----
  {
    id: "wa-raw-milk-farmers-market",
    question: "Can I sell raw milk at a farmers market in Washington?",
    expect: {
      status: "answered",
      decision: "conditional",
      messageIncludes: ["is allowed only under conditions", "$250"],
      citationUrlIncludes: ["15.36.051", "16-101-800"],
    },
    sourceMatrix:
      "WA raw_milk matrix — RCW 15.36.051 license + WAC 16-101-800 label",
    review: PENDING,
  },
  {
    id: "wa-raw-milk-herdshare",
    question: "Can I sell raw milk through a herd share in Washington?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      messageIncludes: ["milk processing plant license"],
      citationUrlIncludes: ["518-RawMilkTruth.pdf"],
    },
    sourceMatrix:
      "WA raw_milk matrix — WSDA: a share is a sale and needs the license",
    review: PENDING,
  },
  {
    id: "wa-raw-milk-interstate",
    question: "Can I ship raw milk to other states from Washington?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "statute_verified",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["ecfr.gov"],
    },
    sourceMatrix: "WA raw_milk matrix — 21 CFR 1240.61 federal interstate ban",
    review: PENDING,
  },
  // ---- Washington × eggs ----
  {
    id: "wa-eggs-farmers-market",
    question: "Can I sell eggs at a farmers market in Washington?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["$30"],
      citationUrlIncludes: ["69.25.050"],
    },
    sourceMatrix: "WA eggs matrix — RCW 69.25.050 handler/dealer license",
    review: PENDING,
  },
  // ---- Montana × cottage food (registered operation + Local Food Choice Act) ----
  {
    id: "mt-cottage-food-farmers-market",
    question: "Can I sell jam at a farmers market in Montana?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      // Both lawful paths must surface: registered cottage food (with the
      // home-kitchen label) and the Local Food Choice Act direct sale.
      messageIncludes: [
        "is allowed only under conditions",
        "Made in a home kitchen",
        "informed end consumer",
      ],
      citationUrlIncludes: ["0500-0500-0010-0170", "0500-0490-0020-0030"],
    },
    sourceMatrix:
      "MT cottage_food matrix — MCA 50-50-116/117 registration + MCA 50-49-203 Local Food Choice Act",
    review: PENDING,
  },
  {
    id: "mt-cottage-food-retail",
    question: "Can I sell my jam in grocery stores in Montana?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "statute_verified",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["0500-0500-0010-0160"],
    },
    sourceMatrix:
      "MT cottage_food matrix — MCA 50-50-116(3) consignment/retail ban + MCA 50-49-203(4)",
    review: PENDING,
  },
  {
    id: "mt-cottage-food-interstate",
    question: "Can I ship my jam to other states from Montana?",
    expect: {
      status: "answered",
      decision: "prohibited",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["0500-0490-0020-0030"],
    },
    sourceMatrix:
      "MT cottage_food matrix — MCA 50-49-203 in-state only + DPHHS no-shipping guidance",
    review: PENDING,
  },
  // ---- Montana × raw milk ----
  {
    id: "mt-raw-milk-on-farm",
    question: "Can I sell raw milk on my farm in Montana?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["is allowed only under conditions", "brucellosis"],
      citationUrlIncludes: ["0500-0490-0020-0030"],
    },
    sourceMatrix:
      "MT raw_milk matrix — MCA 50-49-203(8) small-dairy testing under the Local Food Choice Act",
    review: PENDING,
  },
  {
    id: "mt-raw-milk-retail",
    question: "Can I sell raw milk in grocery stores in Montana?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "agency_guidance",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["Raw-Milk-and-Montana-Local-Food-Choice-Act"],
    },
    sourceMatrix:
      "MT raw_milk matrix — DOL FAQ: licensed retail/wholesale establishments are not informed end consumers",
    review: PENDING,
  },
  // ---- Montana × eggs ----
  {
    id: "mt-eggs-farmers-market",
    question: "Can I sell eggs at a farmers market in Montana?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      messageIncludes: ["3,000 or fewer laying hens", "45°F"],
      citationUrlIncludes: ["FarmEggGuidance.pdf"],
    },
    sourceMatrix:
      "MT eggs matrix — DPHHS farm egg guidance (≤3,000 hens, no license)",
    review: PENDING,
  },
  {
    id: "mt-eggs-retail",
    question: "Can I sell eggs in grocery stores in Montana?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      messageIncludes: ["egg grading license"],
      citationUrlIncludes: ["Egg-Section"],
    },
    sourceMatrix:
      "MT eggs matrix — DOL Egg Section: retail needs a grading license",
    review: PENDING,
  },
  // ---- Wyoming × cottage food (Wyoming Food Freedom Act) ----
  {
    id: "wy-cottage-food-farmers-market",
    question: "Can I sell jam at a farmers market in Wyoming?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["is allowed only under conditions", "only in Wyoming"],
      citationUrlIncludes: ["section-11-49-103"],
    },
    sourceMatrix:
      "WY cottage_food matrix — W.S. 11-49-103 Food Freedom Act direct sale",
    review: PENDING,
  },
  {
    id: "wy-cottage-food-retail",
    question: "Can I sell my jam in grocery stores in Wyoming?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["third party vendor", "made in a home kitchen"],
      citationUrlIncludes: ["section-11-49-103"],
    },
    sourceMatrix:
      "WY cottage_food matrix — W.S. 11-49-103 third-party retail with sign + separate shelving",
    review: PENDING,
  },
  {
    id: "wy-cottage-food-interstate",
    question: "Can I ship my jam to other states from Wyoming?",
    expect: {
      status: "answered",
      decision: "prohibited",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["wffa%209.10_937.pdf"],
    },
    sourceMatrix: "WY cottage_food matrix — WDA FAQ: no interstate shipping",
    review: PENDING,
  },
  // ---- Wyoming × raw milk ----
  {
    id: "wy-raw-milk-on-farm",
    question: "Can I sell raw milk on my farm in Wyoming?",
    expect: {
      status: "answered",
      decision: "conditional",
      messageIncludes: ["is allowed only under conditions", "raw milk"],
      citationUrlIncludes: ["section-11-49-103", "wffa%209.10_937.pdf"],
    },
    sourceMatrix:
      "WY raw_milk matrix — W.S. 11-49-103 + WDA FAQ confirming raw milk sales",
    review: PENDING,
  },
  {
    id: "wy-raw-milk-interstate",
    question: "Can I ship raw milk to other states from Wyoming?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "statute_verified",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["ecfr.gov"],
    },
    sourceMatrix: "WY raw_milk matrix — 21 CFR 1240.61 federal interstate ban",
    review: PENDING,
  },
  // ---- Wyoming × eggs ----
  {
    id: "wy-eggs-farmers-market",
    question: "Can I sell eggs at a farmers market in Wyoming?",
    expect: {
      status: "answered",
      decision: "conditional",
      messageIncludes: ["is allowed only under conditions", "ungraded"],
      citationUrlIncludes: ["section-11-49-103", "wffa%209.10_937.pdf"],
    },
    sourceMatrix:
      "WY eggs matrix — Food Freedom Act direct sale + WDA ungraded-egg carton rules",
    review: PENDING,
  },
  // ---- Nevada × cottage food ----
  {
    id: "nv-cottage-food-farmers-market",
    question: "Can I sell jam at a farmers market in Nevada?",
    expect: {
      status: "answered",
      decision: "conditional",
      messageIncludes: [
        "is allowed only under conditions",
        "MADE IN A COTTAGE FOOD OPERATION",
        "$100,000",
      ],
      citationUrlIncludes: ["NRS-580.html", "cottage-food-faq"],
    },
    sourceMatrix:
      "NV cottage_food matrix — NRS 580.600 in-person sale + SNHD gross-sales cap",
    review: PENDING,
  },
  {
    id: "nv-cottage-food-online-intrastate",
    question: "Can I sell jam online within my state in Nevada?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "statute_verified",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["NRS-580.html"],
    },
    sourceMatrix:
      "NV cottage_food matrix — NRS 580.600 excludes telephone/internet sales (reviewer: SNHD guidance reads this more loosely)",
    review: PENDING,
  },
  {
    id: "nv-cottage-food-retail",
    question: "Can I sell my jam in grocery stores in Nevada?",
    expect: {
      status: "answered",
      decision: "prohibited",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["cottage-food-faq"],
    },
    sourceMatrix:
      "NV cottage_food matrix — SNHD: no consignment, wholesale, or permitted establishments",
    review: PENDING,
  },
  // ---- Nevada × raw milk ----
  {
    id: "nv-raw-milk-on-farm",
    question: "Can I sell raw milk on my farm in Nevada?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: [
        "is allowed only under conditions",
        "county milk commission",
      ],
      citationUrlIncludes: ["NRS-584.html"],
    },
    sourceMatrix: "NV raw_milk matrix — NRS 584.207-.208 certified raw milk",
    review: PENDING,
  },
  // ---- Nevada × eggs ----
  {
    id: "nv-eggs-farmers-market",
    question: "Can I sell eggs at a farmers market in Nevada?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      messageIncludes: ["Producer Certificate", "Grade AA or A"],
      citationUrlIncludes: [
        "Cage-free_requirements",
        "Guidelines%20for%20Sale_2015.pdf",
      ],
    },
    sourceMatrix:
      "NV eggs matrix — NDA annual producer certificate + off-farm sale guidelines",
    review: PENDING,
  },
  // ---- Oregon × cottage food ----
  {
    id: "or-cottage-food-farmers-market",
    question: "Can I sell jam at a farmers market in Oregon?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["is allowed only under conditions", "$50,000"],
      citationUrlIncludes: ["ors616.html"],
    },
    sourceMatrix:
      "OR cottage_food matrix — ORS 616.723 residential-dwelling exemption (cap, products, label)",
    review: PENDING,
  },
  {
    id: "or-cottage-food-interstate",
    question: "Can I ship my jam to other states from Oregon?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      // Oregon does not ban interstate mail-order — the answer must defer to
      // the destination state's law, not declare a prohibition.
      messageIncludes: ["destination state"],
      citationUrlIncludes: ["CottageFoodExemptionFAQ"],
    },
    sourceMatrix:
      "OR cottage_food matrix — ODA FAQ: destination state's law governs interstate shipments",
    review: PENDING,
  },
  // ---- Oregon × raw milk ----
  {
    id: "or-raw-milk-farmers-market",
    question: "Can I sell raw milk at a farmers market in Oregon?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      // Cow milk is banned at retail outright; goat/sheep milk needs ODA
      // licensing off-premises — the answer must carry the cow-milk ban.
      messageIncludes: ["unpasteurized milk or fluid milk from cows"],
      citationUrlIncludes: ["ors621.html"],
    },
    sourceMatrix:
      "OR raw_milk matrix — ORS 621.116 cow-milk retail ban + ORS 621.012 on-farm-only exemption",
    review: PENDING,
  },
  {
    id: "or-raw-milk-interstate",
    question: "Can I ship raw milk to other states from Oregon?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "statute_verified",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["ecfr.gov"],
    },
    sourceMatrix: "OR raw_milk matrix — 21 CFR 1240.61 federal interstate ban",
    review: PENDING,
  },
  {
    id: "or-raw-milk-herdshare-unknown",
    question: "Can I sell raw milk through a herd share in Oregon?",
    expect: {
      status: "unknown",
      messageIncludes: ["I won't guess"],
    },
    sourceMatrix:
      "Fail-closed contract — no OR herdshare statute was found, so herdshare questions answer unknown by design",
    review: PENDING,
  },
  // ---- Oregon × eggs ----
  {
    id: "or-eggs-farmers-market",
    question: "Can I sell eggs at a farmers market in Oregon?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["egg handler"],
      citationUrlIncludes: ["ors632.html"],
    },
    sourceMatrix:
      "OR eggs matrix — ORS 632.715 handler license with producer-direct exemption",
    review: PENDING,
  },
  // ---- Idaho × cottage food (agency-guidance tier, no statute) ----
  {
    id: "id-cottage-food-farmers-market",
    question: "Can I sell jam at a farmers market in Idaho?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      messageIncludes: [
        "not required by Idaho law",
        "Cottage Foods Risk Assessment",
      ],
      citationUrlIncludes: ["cdh.idaho.gov"],
    },
    sourceMatrix:
      "ID cottage_food matrix — CDH Cottage Foods FAQ (no permit, no cap, venue may require risk-assessment form)",
    review: PENDING,
  },
  {
    id: "id-cottage-food-retail",
    question: "Can I sell my jam in grocery stores in Idaho?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "agency_guidance",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["cdh.idaho.gov"],
    },
    sourceMatrix:
      "ID cottage_food matrix — CDH FAQ: third-party/wholesale distribution ends the exemption",
    review: PENDING,
  },
  // ---- Idaho × raw milk ----
  {
    id: "id-raw-milk-herdshare",
    question: "Can I sell raw milk through a herd share in Idaho?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["shall not constitute the sale"],
      citationUrlIncludes: ["37-1101"],
    },
    sourceMatrix:
      "ID raw_milk matrix — I.C. § 37-1101 registered share acquisition is not a sale",
    review: PENDING,
  },
  {
    id: "id-raw-milk-interstate",
    question: "Can I ship raw milk to other states from Idaho?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "statute_verified",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["ecfr.gov"],
    },
    sourceMatrix:
      "ID raw_milk matrix — 21 CFR 1240.61 federal ban + IDAPA 02.04.13 in-state-only limit",
    review: PENDING,
  },
  // ---- Idaho × eggs ----
  {
    id: "id-eggs-farmers-market",
    question: "Can I sell eggs at a farmers market in Idaho?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      messageIncludes: ["UNGRADED EGGS"],
      citationUrlIncludes: ["agri.idaho.gov"],
    },
    sourceMatrix:
      "ID eggs matrix — ISDA <300-bird small-flock exemption with UNGRADED EGGS labeling",
    review: PENDING,
  },
  // ---- California × cottage food ----
  {
    id: "ca-cottage-food-farmers-market",
    question: "Can I sell jam at a farmers market in California?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["$86,206", "Made in a Home Kitchen"],
      citationUrlIncludes: ["114365"],
    },
    sourceMatrix:
      "CA cottage_food matrix — HSC 114365 Class A registration + 2025 CPI cap + 114365.2 labeling",
    review: PENDING,
  },
  {
    id: "ca-cottage-food-interstate",
    question: "Can I ship my jam to other states from California?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "statute_verified",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["113758"],
    },
    sourceMatrix:
      "CA cottage_food matrix — HSC 113758 'direct sale' is a within-state transaction",
    review: PENDING,
  },
  // ---- California × raw milk ----
  {
    id: "ca-raw-milk-farmers-market",
    question: "Can I sell raw milk at a farmers market in California?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      messageIncludes: ["market milk permit"],
      citationUrlIncludes: ["cdfa.ca.gov"],
    },
    sourceMatrix:
      "CA raw_milk matrix — CDFA: retail-legal with an FAC § 33222 market milk permit",
    review: PENDING,
  },
  // ---- California × eggs ----
  {
    id: "ca-eggs-farmers-market",
    question: "Can I sell eggs at a farmers market in California?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      messageIncludes: ["no exemptions"],
      citationUrlIncludes: ["esqm"],
    },
    sourceMatrix:
      "CA eggs matrix — CDFA ESQM registration is universal; no small-flock exemption",
    review: PENDING,
  },
  // ---- Texas × cottage food (SB 541, eff. 2025-09-01) ----
  {
    id: "tx-cottage-food-farmers-market",
    question: "Can I sell jam at a farmers market in Texas?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["$150,000"],
      citationUrlIncludes: ["HS.437"],
    },
    sourceMatrix:
      "TX cottage_food matrix — HSC ch. 437 as amended by SB 541 (no permit, $150k cap, labeling)",
    review: PENDING,
  },
  {
    id: "tx-cottage-food-interstate",
    question: "Can I ship my jam to other states from Texas?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "statute_verified",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["HS.437"],
    },
    sourceMatrix:
      "TX cottage_food matrix — HSC 437.0194(c) in-state-only sales limitation",
    review: PENDING,
  },
  // ---- Texas × raw milk ----
  {
    id: "tx-raw-milk-farmers-market",
    question: "Can I sell raw milk at a farmers market in Texas?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "statute_verified",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["217-31"],
    },
    sourceMatrix:
      "TX raw_milk matrix — 25 TAC 217.31 authorizes only on-farm sales and direct delivery",
    review: PENDING,
  },
  // ---- Texas × eggs ----
  {
    id: "tx-eggs-farmers-market",
    question: "Can I sell eggs at a farmers market in Texas?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["own flock"],
      citationUrlIncludes: ["AG.132"],
    },
    sourceMatrix:
      "TX eggs matrix — Ag. Code § 132.002 own-flock ungraded exemption",
    review: PENDING,
  },
  // ---- Full state × category coverage (added 2026-11-30) ----
  // Every encoded state × category slot carries at least one golden case, so
  // the review packet and CI drift protection span the whole corpus.
  {
    id: "ny-cottage-food-interstate",
    question: "Can I ship my jam to other states from New York?",
    expect: {
      status: "answered",
      decision: "prohibited",
      tier: "agency_guidance",
      messageIncludes: ["is prohibited"],
      citationUrlIncludes: ["agriculture.ny.gov/food-safety/home-processing"],
    },
    sourceMatrix:
      "NY cottage_food matrix — Home Processor Exemption, in-state sales only",
    review: PENDING,
  },
  {
    id: "ny-raw-milk-on-farm",
    question: "Can I sell raw milk on my farm in New York?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: [
        "is allowed only under conditions",
        "Permit to sell raw milk",
      ],
      citationUrlIncludes: ["raw-milk-sales-regulations"],
    },
    sourceMatrix:
      "NY raw_milk matrix — 1 NYCRR 2.3(b) permit, on-farm direct sales only",
    review: PENDING,
  },
  {
    id: "ny-eggs-farmers-market",
    question: "Can I sell eggs at a farmers market in New York?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      messageIncludes: ["is allowed only under conditions", "45°F"],
      citationUrlIncludes: ["shelleggs_regulationsandlabelingrequirements"],
    },
    sourceMatrix: "NY eggs matrix — NYS Ag & Markets shell-egg rules",
    review: PENDING,
  },
  {
    id: "pa-cottage-food-farmers-market",
    question: "Can I sell jam at a farmers market in Pennsylvania?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      messageIncludes: [
        "is allowed only under conditions",
        "Limited Food Establishment",
      ],
      citationUrlIncludes: ["limited%20food%20establishment"],
    },
    sourceMatrix:
      "PA cottage_food matrix — PDA Limited Food Establishment registration",
    review: PENDING,
  },
  {
    id: "pa-raw-milk-herdshare",
    question: "Can I sell raw milk through a herd share in Pennsylvania?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "statute_verified",
      messageIncludes: ["is allowed only under conditions", "raw milk permit"],
      citationUrlIncludes: ["s59a.402"],
    },
    sourceMatrix:
      "PA raw_milk matrix — 7 Pa. Code § 59a.402 counts herd-share deliveries as sales",
    review: PENDING,
  },
  {
    id: "pa-eggs-farmers-market",
    question: "Can I sell eggs at a farmers market in Pennsylvania?",
    expect: {
      status: "answered",
      decision: "conditional",
      tier: "agency_guidance",
      messageIncludes: [
        "is allowed only under conditions",
        "3,000 laying hens",
      ],
      citationUrlIncludes: ["eggs%20from%20small%20flock%20producers"],
    },
    sourceMatrix: "PA eggs matrix — PDA small-flock exemption",
    review: PENDING,
  },
  {
    id: "scoped-answer-without-channel",
    question: "Can I sell eggs in Nevada?",
    expect: {
      status: "answered",
      decision: "conditional",
      messageIncludes: [
        "is allowed only under conditions",
        "applies only to these sales channels",
        "Other channels are not covered",
      ],
      citationUrlIncludes: ["Cage-free_requirements"],
    },
    sourceMatrix:
      "Engine contract — every covered NV eggs channel is conditional, so the answer is scoped to those channels",
    review: PENDING,
  },
  {
    id: "clarify-multiple-channels",
    question:
      "Can I sell jam at a farmers market and ship it to other states from Washington?",
    expect: {
      status: "clarify",
      messageIncludes: ["one sales channel at a time"],
    },
    sourceMatrix:
      "Engine contract — two channels named, so it asks instead of answering one",
    review: PENDING,
  },
  // ---- Fail-closed paths ----
  {
    id: "clarify-channel-when-channels-disagree",
    question: "Can I sell jam in Montana?",
    expect: {
      status: "clarify",
      messageIncludes: ["how you'd be selling"],
    },
    sourceMatrix:
      "Engine contract — channels disagree, so it must ask, not aggregate",
    review: PENDING,
  },
  {
    id: "unknown-uncovered-state",
    question: "Can I sell raw milk in Florida?",
    expect: {
      status: "unknown",
      messageIncludes: ["I won't guess", "ask the regulator directly"],
    },
    sourceMatrix:
      "Fail-closed contract — no corpus for FL, agency path instead of a guess",
    review: PENDING,
  },
  {
    id: "unknown-uncovered-category",
    question: "Can I sell meat at a farmers market in Washington?",
    expect: {
      status: "unknown",
      messageIncludes: ["I won't guess"],
    },
    sourceMatrix: "Fail-closed contract — meat is not in the wedge corpus",
    review: PENDING,
  },
];

// Advisory phrasing that must never appear in a served answer, whether it
// came from the deterministic template or the model: the corpus states what
// the statute says, it never tells the seller what to do. Shared by the
// golden eval and the explain seam's output validator.
export const ADVISORY_PHRASING =
  /\byou should\b|\byou must\b|\byou need to\b|\bwe recommend\b|\bi recommend\b|\bmake sure you\b/i;

/**
 * The launch gate (docs/producer-platform-plan.md, P0 trust gates): the
 * regulation chat serves answers only once every golden case has documented
 * attorney/FTCLDF/extension sign-off. There is deliberately no env override —
 * a flag someone can set in a dashboard would be a gate that isn't one.
 * Approving a case requires editing its review block with the reviewer's
 * name and date, which is exactly the friction the gate exists to create.
 */
export function allGoldenCasesApproved(cases: GoldenCase[]): boolean {
  return (
    cases.length > 0 &&
    cases.every(
      (entry) =>
        entry.review.status === "approved" &&
        !!entry.review.reviewer &&
        /^\d{4}-\d{2}-\d{2}$/.test(entry.review.reviewedAt ?? "")
    )
  );
}

export function regulationsChatLaunched(): boolean {
  return allGoldenCasesApproved(GOLDEN_CASES);
}
