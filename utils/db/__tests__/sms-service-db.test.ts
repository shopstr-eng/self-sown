/**
 * @jest-environment node
 */
jest.setTimeout(180000);

jest.mock("@/utils/server/content-moderation", () => ({
  assertPublicEventAllowed: jest.fn(async () => undefined),
  filterAllowedPublicEvents: jest.fn(async (events: unknown[]) => events),
  assessPublicEvent: jest.fn(async () => true),
  setModerationDecisionStore: jest.fn(),
}));

const send = jest.fn(
  async (_to: string, _body: string) =>
    ({ ok: true, sid: "SM1" }) as
      | { ok: true; sid: string }
      | { ok: false; errorCode: number }
);
jest.mock("@/utils/sms/twilio-client", () => ({
  sendTwilioSms: (to: string, body: string) => send(to, body),
}));

import { normalizeUsPhone } from "@self-sown/domain";

test("names that could carry a link or number are left out", async () => {
  const { smsSafeName } = await import("@/utils/sms/sms-service");
  for (const good of ["Jane O'Brien-Núñez", "J. Smith, Jr.", "Farm & Co. 1890"])
    expect(smsSafeName(good)).toBe(good);
  for (const bad of [
    "evil.com",
    "go to evil。com",
    "http://x",
    "call 503 555 0100",
    "@handle",
    "x".repeat(41),
    "",
    7,
  ])
    expect(smsSafeName(bad)).toBeNull();
});

test.each([
  ["confirmed", "Self-sown: Your order from Green Farm is confirmed."],
  ["shipped", "Self-sown: Your order from Green Farm has shipped."],
  ["completed", "Self-sown: Your order from Green Farm is complete."],
  ["canceled", "Self-sown: Your order from Green Farm was canceled."],
])("buyer update text describes the %s status", async (status, expected) => {
  const { formatBuyerOrderUpdateText } =
    await import("@/utils/sms/sms-service");
  const text = formatBuyerOrderUpdateText(status, "Green Farm");

  expect(text).toBe(`${expected} Reply STOP to opt out.`);
  expect(text.length).toBeLessThanOrEqual(160);
});

test("buyer update text excludes unsafe shop names and stays within SMS length limits", async () => {
  const { formatBuyerOrderUpdateText } =
    await import("@/utils/sms/sms-service");
  const text = formatBuyerOrderUpdateText("confirmed", "evil.com");

  expect(text).toBe(
    "Self-sown: Your order is confirmed. Reply STOP to opt out."
  );
  expect(
    formatBuyerOrderUpdateText("confirmed", "Á".repeat(40)).length
  ).toBeLessThanOrEqual(160);
  expect(
    formatBuyerOrderUpdateText("custom", "Á".repeat(40)).length
  ).toBeLessThanOrEqual(160);
});

test("buyer update texts stay disabled unless SMS alerts are explicitly enabled", async () => {
  const previous = process.env.SMS_ALERTS_ENABLED;
  delete process.env.SMS_ALERTS_ENABLED;
  try {
    const { smsAlertsEnabled, textBuyerOrderUpdate } =
      await import("@/utils/sms/sms-service");
    expect(smsAlertsEnabled()).toBe(false);
    await textBuyerOrderUpdate("order-flag-check", "status", "Green Farm");
    expect(send).not.toHaveBeenCalled();
  } finally {
    if (previous === undefined) delete process.env.SMS_ALERTS_ENABLED;
    else process.env.SMS_ALERTS_ENABLED = previous;
  }
});

const maybeIt = process.env.RUN_TESTCONTAINERS === "1" ? test : test.skip;

test("only usable US numbers are accepted", () => {
  expect(normalizeUsPhone("(503) 555-0100")).toBe("+15035550100");
  expect(normalizeUsPhone("1 503 555 0100")).toBe("+15035550100");
  for (const bad of [
    "+44 20 7946 0958",
    "876-555-0100",
    "900-555-0100",
    "123",
    5,
  ])
    expect(normalizeUsPhone(bad)).toBeNull();
});

maybeIt("verification, consent, dedupe, caps and STOP", async () => {
  const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
  const container = await new PostgreSqlContainer("postgres:15-alpine").start();
  process.env.DATABASE_URL = container.getConnectionUri();
  jest.unmock("pg");
  const db = await import("@/utils/db/db-service");
  const sms = await import("@/utils/sms/sms-service");
  try {
    const deadline = Date.now() + 60000;
    db.getDbPool();
    for (;;) {
      const found = await db
        .getDbPool()
        .query("SELECT to_regclass('public.sms_messages') AS t");
      if (found.rows[0].t) break;
      if (Date.now() > deadline) throw new Error("tables not created");
      await new Promise((resolve) => setTimeout(resolve, 200));
    }

    // Switched off: nothing is sent, but consent is still recorded.
    delete process.env.SMS_ALERTS_ENABLED;
    await sms.alertSellerOfNewOrder("seller", "o1");
    await sms.saveBuyerSmsConsent("o1", "+15035550100");
    expect(send).not.toHaveBeenCalled();
    expect(
      (
        await db
          .getDbPool()
          .query("SELECT phone FROM sms_order_consents WHERE order_id = $1", [
            "o1",
          ])
      ).rows[0]?.phone
    ).toBe("+15035550100");
    process.env.SMS_ALERTS_ENABLED = "true";
    await sms.saveBuyerSmsConsent("sms-flag-check", "+15035550123");
    delete process.env.SMS_ALERTS_ENABLED;
    await sms.textBuyerOrderUpdate("sms-flag-check", "status", "Green Farm");
    expect(send).not.toHaveBeenCalled();
    process.env.SMS_ALERTS_ENABLED = "true";

    // An unverified number gets no order texts.
    expect(await sms.startSellerVerification("seller", "+15035550111")).toBe(
      true
    );
    const code = /code is (\d{6})/.exec(send.mock.calls[0]![1])![1]!;
    await sms.alertSellerOfNewOrder("seller", "o1");
    expect(send).toHaveBeenCalledTimes(1);

    const wrong = code === "000000" ? "111111" : "000000";
    expect(await sms.confirmSellerVerification("seller", wrong)).toBe(false);
    expect(await sms.confirmSellerVerification("seller", code)).toBe(true);

    // Once per order.
    await sms.alertSellerOfNewOrder("seller", "o1", "Jane Doe", "Green Farm");
    await sms.alertSellerOfNewOrder("seller", "o1", "Jane Doe", "Green Farm");
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.at(-1)![1]).toContain(
      "Green Farm has a new order from Jane Doe."
    );

    // Five wrong guesses lock the code, even if the sixth is right.
    await sms.startSellerVerification("other", "+15035550122");
    const second = /code is (\d{6})/.exec(send.mock.calls.at(-1)![1])![1]!;
    for (let i = 0; i < 5; i += 1)
      await sms.confirmSellerVerification(
        "other",
        second === "000000" ? "111111" : "000000"
      );
    expect(await sms.confirmSellerVerification("other", second)).toBe(false);

    // The first buyer consent for an order can't be redirected.
    send.mockClear();
    await sms.saveBuyerSmsConsent("o2", "+15035550133");
    await sms.saveBuyerSmsConsent("o2", "+15035550144");
    await sms.textBuyerOrderUpdate("o2", "shipped", "Green Farm");
    await sms.textBuyerOrderUpdate("o2", "shipped", "Green Farm");
    expect(send.mock.calls[0]![1]).toContain("order from Green Farm has");
    expect(send.mock.calls.map((call) => call[0])).toEqual(["+15035550133"]);

    // A buyer STOP / Twilio 21610 on one order suppresses updates for that
    // phone on later orders without disabling seller alerts using that number.
    send.mockClear();
    await sms.saveBuyerSmsConsent("buyer-stop-1", "+15035550111");
    await sms.saveBuyerSmsConsent("buyer-stop-2", "+15035550111");
    send.mockResolvedValueOnce({ ok: false, errorCode: 21610 });
    await sms.textBuyerOrderUpdate("buyer-stop-1", "shipped");
    expect(send).toHaveBeenCalledTimes(1);
    await sms.textBuyerOrderUpdate("buyer-stop-2", "confirmed");
    expect(send).toHaveBeenCalledTimes(1);
    expect((await sms.getSellerAlerts("seller")).enabled).toBe(true);
    expect(
      (
        await db
          .getDbPool()
          .query("SELECT phone FROM sms_buyer_opt_outs WHERE phone = $1", [
            "+15035550111",
          ])
      ).rows
    ).toHaveLength(1);

    // Daily cap per number.
    send.mockClear();
    for (let i = 0; i < 10; i += 1)
      await sms.textBuyerOrderUpdate("o2", `type-${i}`);
    expect(send).toHaveBeenCalledTimes(4);

    // Account opt-out then opt-in restores texts. A website opt-in must not
    // clear a carrier STOP recorded in sms_buyer_opt_outs.
    send.mockClear();
    await sms.saveBuyerSmsConsent("reopt-1", "+15035550177", "buyer-reopt");
    await sms.saveUserSmsConsent("buyer-reopt", {
      optedIn: false,
      phone: null,
      source: "/settings/user-profile",
    });
    await sms.textBuyerOrderUpdate("reopt-1", "confirmed");
    expect(send).not.toHaveBeenCalled();
    await sms.saveUserSmsConsent("buyer-reopt", {
      optedIn: true,
      phone: "+15035550177",
      source: "/settings/user-profile",
    });
    await sms.textBuyerOrderUpdate("reopt-1", "shipped");
    expect(send).toHaveBeenCalledTimes(1);
    await db.getDbPool().query(
      `INSERT INTO sms_buyer_opt_outs (phone) VALUES ($1)
       ON CONFLICT (phone) DO NOTHING`,
      ["+15035550177"]
    );
    await sms.saveUserSmsConsent("buyer-reopt", {
      optedIn: true,
      phone: "+15035550177",
      source: "/settings/user-profile",
    });
    send.mockClear();
    await sms.textBuyerOrderUpdate("reopt-1", "completed");
    expect(send).not.toHaveBeenCalled();
    expect(
      (
        await db
          .getDbPool()
          .query("SELECT phone FROM sms_buyer_opt_outs WHERE phone = $1", [
            "+15035550177",
          ])
      ).rows
    ).toHaveLength(1);

    // A seller's 21610 still turns off seller alerts without creating a
    // buyer opt-out for that seller's number.
    await db.getDbPool().query(
      `INSERT INTO sms_seller_alerts (pubkey, phone, enabled)
         VALUES ($1, $2, TRUE)`,
      ["seller2", "+15035550166"]
    );
    send.mockResolvedValueOnce({ ok: false, errorCode: 21610 });
    await sms.alertSellerOfNewOrder("seller2", "o3");
    expect((await sms.getSellerAlerts("seller2")).enabled).toBe(false);
    expect(
      (
        await db
          .getDbPool()
          .query("SELECT phone FROM sms_buyer_opt_outs WHERE phone = $1", [
            "+15035550166",
          ])
      ).rows
    ).toHaveLength(0);
  } finally {
    await db.closeDbPool();
    await container.stop();
  }
});
