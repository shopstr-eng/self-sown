/** @jest-environment jsdom */
import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import FarmFeeCalculatorPage from "@/pages/tools/farm-fee-calculator";
import {
  FARM_FEE_CALCULATOR_COPY,
  calculatorHeadline,
  estimateFees,
} from "@/utils/fees/farm-fees";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({
    href,
    children,
    ...props
  }: React.PropsWithChildren<{ href: string }>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const mockQuery: Record<string, string> = {};
jest.mock("next/router", () => ({
  useRouter: () => ({
    back: jest.fn(),
    isReady: true,
    query: mockQuery,
  }),
}));

jest.mock("next/head", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const COPY = FARM_FEE_CALCULATOR_COPY;
const CTA_HREF = "/onboarding/new-account?flow=seller&utm_campaign=IDEA-002";

describe("farm fee calculator", () => {
  beforeEach(() => {
    for (const key of Object.keys(mockQuery)) delete mockQuery[key];
  });

  it("shows the example result until a store is picked", () => {
    render(<FarmFeeCalculatorPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      COPY.h1
    );
    expect(screen.getByLabelText(COPY.pickerLabel)).toHaveValue("");
    expect(
      screen.getByText(
        /Example based on \$2,000 in monthly sales and 40 orders/
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /See what farm stores cost in a year at \$2,000 in monthly sales/,
      })
    ).toBeInTheDocument();
  });

  it("updates the headline from annual fee-model totals when Barn2Door is picked", () => {
    render(<FarmFeeCalculatorPage />);
    fireEvent.change(screen.getByLabelText(COPY.pickerLabel), {
      target: { value: "barn2door" },
    });
    const result = estimateFees({
      monthlySales: 2000,
      orderCount: 40,
      averageOrderValue: 50,
    });
    const copy = calculatorHeadline(result, "barn2door");
    expect(
      screen.getByRole("heading", { level: 2, name: copy.headline })
    ).toBeInTheDocument();
    expect(screen.getByText(copy.support)).toBeInTheDocument();
    expect(screen.queryByText(/Example based on/)).not.toBeInTheDocument();
    const barnRow = screen.getByRole("row", { name: /Barn2Door/ });
    expect(barnRow.className).toMatch(/bg-primary-yellow/);
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://self-sown.com/tools/farm-fee-calculator"
    );
  });

  it("says at least when the picked store annual total is incomplete", () => {
    render(<FarmFeeCalculatorPage />);
    fireEvent.change(screen.getByLabelText(COPY.pickerLabel), {
      target: { value: "grazecart" },
    });
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /GrazeCart costs you at least/,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Some GrazeCart fees are unverified, so its actual cost may be higher."
      )
    ).toBeInTheDocument();
  });

  it("keeps the default answer for Nothing yet and Other", () => {
    render(<FarmFeeCalculatorPage />);
    const picker = screen.getByLabelText(COPY.pickerLabel);
    fireEvent.change(picker, { target: { value: "nothing" } });
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /See what farm stores cost in a year/,
      })
    ).toBeInTheDocument();
    fireEvent.change(picker, { target: { value: "other" } });
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /See what farm stores cost in a year/,
      })
    ).toBeInTheDocument();
  });

  it("puts one Open a free stall action under the headline", () => {
    render(<FarmFeeCalculatorPage />);
    const ctas = screen.getAllByRole("link", { name: COPY.cta });
    expect(ctas).toHaveLength(1);
    expect(ctas[0]).toHaveAttribute("href", CTA_HREF);
    expect(screen.getByText(COPY.helper)).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: COPY.ctaAlternate })
    ).not.toBeInTheDocument();
    const live = document.querySelector('[aria-live="polite"]');
    expect(live).toContainElement(ctas[0]!);
  });

  it("hides the result and offer button when inputs are invalid", () => {
    render(<FarmFeeCalculatorPage />);
    fireEvent.change(screen.getByLabelText("Monthly sales ($)"), {
      target: { value: "10" },
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: COPY.cta })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { level: 2, name: /farm stores cost/ })
    ).not.toBeInTheDocument();
  });

  it("shows one prices-checked date and no email gate", () => {
    render(<FarmFeeCalculatorPage />);
    expect(screen.getAllByText(/January 1, 2027/).length).toBeGreaterThan(0);
    expect(screen.queryByText("2026-12-21")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/email/i)).not.toBeInTheDocument();
  });
});
