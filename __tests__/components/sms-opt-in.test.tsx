import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import SmsOptIn, { EMPTY_SMS_OPT_IN } from "@/components/sms-opt-in";
import { SMS_CONSENT_LEAD } from "@self-sown/domain";
import { useState } from "react";

function Harness() {
  const [value, setValue] = useState(EMPTY_SMS_OPT_IN);
  return <SmsOptIn value={value} onChange={setValue} />;
}

describe("SmsOptIn", () => {
  it("shows an unchecked optional consent checkbox without requiring SMS to be enabled", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const checkbox = screen.getByRole("checkbox");
    expect(checkbox).not.toBeChecked();
    expect(
      screen.getByText(SMS_CONSENT_LEAD, { exact: false })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute(
      "href",
      "/terms"
    );
    expect(
      screen.getByRole("link", { name: "Privacy Policy" })
    ).toHaveAttribute("href", "/privacy");

    await user.click(checkbox);
    expect(checkbox).toBeChecked();
  });
});
