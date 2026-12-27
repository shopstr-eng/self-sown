import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { ComponentProps } from "react";
import CompactPriceDisplay, {
  DisplayCheckoutCost,
  calculateTotalCost,
  formatWithCommas,
} from "../display-monetary-info";

type MonetaryInfo = ComponentProps<typeof CompactPriceDisplay>["monetaryInfo"];

describe("CompactPriceDisplay", () => {
  it("formats large prices in full", () => {
    const monetaryInfo: MonetaryInfo = { price: 50000, currency: "SATS" };
    render(<CompactPriceDisplay monetaryInfo={monetaryInfo} />);
    expect(screen.getByText(/50,000\s+sats/)).toBeInTheDocument();
  });

  it('displays "Added Cost" shipping correctly', () => {
    const monetaryInfo: MonetaryInfo = {
      price: 1000,
      currency: "USD",
      shippingType: "Added Cost",
      shippingCost: 50,
    };
    render(<CompactPriceDisplay monetaryInfo={monetaryInfo} />);
    expect(screen.getByText("$1,000.00")).toBeInTheDocument();
    expect(screen.getByText("+ shipping")).toBeInTheDocument();
  });

  it('displays "Free Shipping" correctly', () => {
    const monetaryInfo: MonetaryInfo = {
      price: 2000,
      currency: "SATS",
      shippingType: "Free",
    };
    render(<CompactPriceDisplay monetaryInfo={monetaryInfo} />);
    expect(screen.getByText("2,000 sats")).toBeInTheDocument();
    expect(screen.getByText("Free Ship")).toBeInTheDocument();
  });

  it('displays "Pickup Only" correctly', () => {
    const monetaryInfo: MonetaryInfo = {
      price: 300,
      currency: "SATS",
      shippingType: "Pickup",
    };
    render(<CompactPriceDisplay monetaryInfo={monetaryInfo} />);
    expect(screen.getByText(/300\s+sats/)).toBeInTheDocument();
    expect(screen.getByText("Pickup Only")).toBeInTheDocument();
  });

  it('displays "Free / Pickup" correctly', () => {
    const monetaryInfo: MonetaryInfo = {
      price: 450,
      currency: "SATS",
      shippingType: "Free/Pickup",
    };
    render(<CompactPriceDisplay monetaryInfo={monetaryInfo} />);
    expect(screen.getByText(/450\s+sats/)).toBeInTheDocument();
    expect(screen.getByText("Free/Pickup")).toBeInTheDocument();
  });

  it('displays "Added Cost / Pickup" correctly', () => {
    const monetaryInfo: MonetaryInfo = {
      price: 1000,
      currency: "SATS",
      shippingType: "Added Cost/Pickup",
      shippingCost: 50,
    };
    render(<CompactPriceDisplay monetaryInfo={monetaryInfo} />);
    expect(screen.getByText("1,000 sats")).toBeInTheDocument();
    expect(screen.getByText("+ shipping")).toBeInTheDocument();
  });

  it("does not display a shipping label if no shipping type is provided", () => {
    const monetaryInfo: MonetaryInfo = { price: 100, currency: "SATS" };
    render(<CompactPriceDisplay monetaryInfo={monetaryInfo} />);
    const mainSpan = screen.getByText(/100 sats/);
    expect(mainSpan.textContent?.trim()).toBe("100 sats");
  });
});

describe("DisplayCheckoutCost", () => {
  it("renders price and shipping type correctly", () => {
    const monetaryInfo: MonetaryInfo = {
      price: 1500,
      currency: "USD",
      shippingType: "Free",
    };
    render(<DisplayCheckoutCost monetaryInfo={monetaryInfo} />);
    expect(screen.getByText("$1,500.00")).toBeInTheDocument();
    expect(screen.getByText("Shipping: Free")).toBeInTheDocument();
  });

  it("renders only price if shipping type is not provided", () => {
    const monetaryInfo: MonetaryInfo = { price: 2500, currency: "SATS" };
    render(<DisplayCheckoutCost monetaryInfo={monetaryInfo} />);
    expect(screen.getByText("2,500 sats")).toBeInTheDocument();
    expect(screen.queryByText(/Shipping:/)).not.toBeInTheDocument();
  });
});

describe("calculateTotalCost", () => {
  it("adds shipping cost to the price", () => {
    const info = { price: 100, shippingCost: 50, currency: "USD" };
    expect(calculateTotalCost(info)).toBe(150);
  });

  it("handles missing shipping cost by adding 0", () => {
    const info = { price: 100, currency: "USD" };
    expect(calculateTotalCost(info)).toBe(100);
  });

  it("works with zero values", () => {
    const info = { price: 0, shippingCost: 0, currency: "USD" };
    expect(calculateTotalCost(info)).toBe(0);
  });
});

describe("formatWithCommas", () => {
  it("formats a number with commas", () => {
    expect(formatWithCommas(1234567, "SATS")).toBe("1,234,567 sats");
  });

  it("does not add commas to numbers less than 1000", () => {
    expect(formatWithCommas(999, "SATS")).toBe("999 sats");
  });

  it("handles numbers with decimal points", () => {
    expect(formatWithCommas(1234.56, "USD")).toBe("$1,234.56");
  });

  it("does not round a price up through float noise", () => {
    expect(formatWithCommas(1.1, "USD")).toBe("$1.10");
  });

  it('returns "0 sats" for an amount of 0', () => {
    expect(formatWithCommas(0, "SATS")).toBe("0 sats");
  });
});
