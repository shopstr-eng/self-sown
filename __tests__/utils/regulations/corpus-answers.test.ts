// Answer-level tests over the REAL wedge corpus data: not "does a channel
// exist" but "what does the engine actually answer". These pin the questions
// a completion review flagged — a no-channel question must never aggregate
// incompatible channels into a wrong verdict, and a resolved intrastate
// channel must carry the full requirement set.
//
// Pure: evaluateMatrix is a pure function; these tests feed it the corpus
// rows exactly as the store would (filtered by state + category).

import { WEDGE_CORPUS } from "@/utils/regulations/corpus";
import { evaluateMatrix } from "@/utils/regulations/engine";
import { parseQuestionSlots } from "@/utils/regulations/question-parser";
import type { CorpusRule } from "@/utils/regulations/schema";

function rulesFor(state: string, category: string): CorpusRule[] {
  return WEDGE_CORPUS.filter(
    (rule) => rule.state === state && rule.category === category
  );
}

function answer(question: string) {
  const slots = parseQuestionSlots(question);
  const rules =
    slots.state && slots.category ? rulesFor(slots.state, slots.category) : [];
  return evaluateMatrix(slots, rules);
}

describe("engine answers over the wedge corpus", () => {
  it("never aggregates incompatible channels: 'sell jam in Montana' asks how", () => {
    // MT cottage food: direct channels are conditional, retail/wholesale/
    // interstate are prohibited. No channel resolved -> clarify, NOT a
    // prohibited verdict over a lawful farmers-market sale.
    const result = answer("Can I sell jam in Montana?");
    expect(result.status).toBe("clarify");
    expect(result.missing).toContain("channel");
    expect(result.decision).toBeNull();
  });

  it("MT cottage food at a farmers market carries BOTH lawful paths", () => {
    const result = answer("Can I sell jam at a farmers market in Montana?");
    expect(result.status).toBe("answered");
    expect(result.decision).toBe("conditional");
    const ids = result.rules.map((rule) => rule.id);
    for (const required of [
      "mt-cottage_food-farmers_market-cottage-registration",
      "mt-cottage_food-farmers_market-local-food-choice-act",
    ]) {
      expect(ids).toContain(required);
    }
  });

  it("WA raw milk at a farmers market: conditional with license and warning label", () => {
    const result = answer(
      "Can I sell raw milk at a farmers market in Washington?"
    );
    expect(result.status).toBe("answered");
    expect(result.decision).toBe("conditional");
    const citations = result.rules.map((rule) => rule.citation_url);
    expect(citations.some((url) => url.includes("15.36.051"))).toBe(true);
    expect(citations.some((url) => url.includes("16-101-800"))).toBe(true);
  });

  it("MT raw milk in grocery stores: prohibited (stores are not informed end consumers)", () => {
    const result = answer("Can I sell raw milk in grocery stores in Montana?");
    expect(result.status).toBe("answered");
    expect(result.decision).toBe("prohibited");
    expect(result.rules[0]?.citation_url).toContain("liv.mt.gov");
  });

  it("interstate raw milk is prohibited in the new wedge states via the federal rule", () => {
    for (const state of ["Washington", "Montana", "Wyoming", "Nevada"]) {
      const result = answer(
        `Can I ship raw milk to other states from ${state}?`
      );
      expect(result.status).toBe("answered");
      expect(result.decision).toBe("prohibited");
      expect(
        result.rules.some((rule) => rule.citation_url.includes("ecfr.gov"))
      ).toBe(true);
    }
  });

  it("herd shares in MT/WY/NV answer unknown — no statute covers them", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    for (const state of ["Montana", "Wyoming", "Nevada"]) {
      const result = answer(
        `Can I sell raw milk through a herd share in ${state}?`
      );
      expect(result.status).toBe("unknown");
    }
    warn.mockRestore();
  });

  it("NV cottage food online is outside the in-person exemption", () => {
    const result = answer("Can I sell jam online within my state in Nevada?");
    expect(result.status).toBe("answered");
    expect(result.decision).toBe("prohibited");
    expect(result.rules[0]?.citation_url).toContain("NRS-580");
  });

  it("uncovered states fail closed to unknown", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const result = answer("Can I sell raw milk in Florida?");
    expect(result.status).toBe("unknown");
    expect(result.reason).toBe("no_corpus_for_state_category");
    warn.mockRestore();
  });
});
