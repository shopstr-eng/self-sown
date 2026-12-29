import { formatDate, formatDateTime, formatPrice } from "../format";

describe("shared display format", () => {
  test("writes dates as Jan 4, 2027", () => {
    expect(formatDate(new Date(2027, 0, 4))).toBe("Jan 4, 2027");
  });

  test("writes fiat as $1,250.00 and sats with a unit", () => {
    expect(formatPrice(1250, "USD")).toBe("$1,250.00");
    expect(formatPrice(24.5, "usd")).toBe("$24.50");
    expect(formatPrice(1500, "SATS")).toBe("1,500 sats");
  });

  test("includes a clock time on date-times", () => {
    expect(formatDateTime(new Date(2027, 0, 4, 15, 15))).toMatch(
      /^Jan 4, 2027, 3:15 PM$/
    );
  });
});
