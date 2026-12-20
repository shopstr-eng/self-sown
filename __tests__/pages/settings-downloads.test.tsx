import { renderToStaticMarkup } from "react-dom/server";
import SettingsPage from "@/pages/settings";

jest.mock("next/router", () => ({ useRouter: () => ({}) }));
jest.mock("@/utils/nostr/nostr-helper-functions", () => ({
  LogOut: jest.fn(),
}));
jest.mock(
  "@/components/utility-components/protected-route",
  () =>
    ({ children }: { children: React.ReactNode }) =>
      children
);
jest.mock("@/components/utility-components/pro-membership-context", () => ({
  useProMembership: () => ({ membership: { isLifetime: false } }),
}));

test("settings offers both Android downloads without a paid membership", () => {
  const html = renderToStaticMarkup(<SettingsPage />);
  expect(html).toContain(
    'href="https://play.google.com/store/apps/details?id=com.selfsown.mobile"'
  );
  expect(html).toContain('src="/get-it-on-google-play.png"');
  expect(html).toContain(
    'href="https://zapstore.dev/apps/com.selfsown.mobile"'
  );
  expect(html).toContain('src="/get-it-on-zapstore.png"');
});
