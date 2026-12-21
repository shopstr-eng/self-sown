/** @jest-environment jsdom */
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";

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

import ComparisonLinks, {
  COMPARISON_LINKS,
} from "@/components/seo/comparison-links";

test("renders the requested comparison and alternatives as crawlable links", () => {
  render(<ComparisonLinks />);
  for (const item of COMPARISON_LINKS) {
    expect(screen.getByRole("link", { name: item.label })).toHaveAttribute(
      "href",
      item.href
    );
  }
});
