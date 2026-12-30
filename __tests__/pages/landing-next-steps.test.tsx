/** @jest-environment jsdom */
import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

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

const mockPush = jest.fn();
jest.mock("next/router", () => ({
  useRouter: () => ({
    back: jest.fn(),
    push: mockPush,
  }),
}));

jest.mock("@heroui/react", () => ({
  Button: ({
    children,
    onClick,
    className,
  }: {
    children: ReactNode;
    onClick?: () => void;
    className?: string;
  }) => (
    <button type="button" className={className} onClick={onClick}>
      {children}
    </button>
  ),
}));

import SeoPage from "@/components/seo/seo-page";
import Faq from "@/pages/faq";
import VendorGuidePage from "@/pages/vendor-guide";
import { getSeoPage } from "@/utils/seo";
import { GUIDES } from "@/utils/seo/guides";

const SELLER_SIGNUP = "/onboarding/new-account?flow=seller";

describe("landing page next steps", () => {
  beforeEach(() => {
    mockPush.mockClear();
  });

  it("puts Start free on Self-sown on every /best guide, linking to seller signup", () => {
    for (const guide of Object.values(GUIDES)) {
      const page = getSeoPage(guide.path);
      expect(page).not.toBeNull();
      const { unmount } = render(<SeoPage page={page!} />);
      const cta = screen.getAllByRole("link", {
        name: "Start free on Self-sown",
      })[0];
      expect(cta).toBeDefined();
      expect(cta).toHaveAttribute("href", SELLER_SIGNUP);
      const heading = screen.getByRole("heading", { level: 1 });
      expect(
        heading.compareDocumentPosition(cta!) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      unmount();
    }
  });

  it("does not add the best-guide top CTA to comparison pages", () => {
    const page = getSeoPage("/vs/shopify");
    expect(page).not.toBeNull();
    render(<SeoPage page={page!} />);
    expect(
      screen.queryByRole("link", { name: "Start free on Self-sown" })
    ).not.toBeInTheDocument();
  });

  it("sends the vendor guide closing action to seller signup", () => {
    render(<VendorGuidePage />);
    expect(
      screen.queryByRole("button", { name: "Free Milk" })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open a stall" }));
    expect(mockPush).toHaveBeenCalledWith(SELLER_SIGNUP);
    expect(screen.getAllByText("Video coming soon").length).toBeGreaterThan(0);
  });

  it("links the FAQ heading area to the vendor guide", () => {
    render(<Faq />);
    const heading = screen.getByRole("heading", {
      name: "Frequently Asked Questions",
    });
    const links = screen.getAllByRole("link", { name: "Vendor Guide" });
    const topLink = links.find(
      (link) =>
        heading.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(topLink).toHaveAttribute("href", "/vendor-guide");
    const firstQuestion = screen.getByRole("button", {
      name: /What is Self-sown/,
    });
    expect(topLink).toBeDefined();
    expect(
      topLink!.compareDocumentPosition(firstQuestion) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
});
