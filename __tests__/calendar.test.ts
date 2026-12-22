/** @jest-environment node */
import {
  seriesSchema,
  expand,
  remaining,
  type Booking,
} from "@/utils/calendar/model";
import {
  calendarEvent,
  parseCalendar,
  pendingEvents,
  rsvp,
} from "@/utils/calendar/nip52";
import { processReminders } from "@/utils/calendar/store";
import { getUncachableSendGridClient } from "@/utils/email/sendgrid-client";
import { notify } from "@/utils/calendar/delivery";
import { act } from "@/utils/calendar/actions";
import { getDbPool } from "@/utils/db/db-service";
import { randomBytes } from "node:crypto";
import { main } from "../packages/cli/src/cli";
jest.mock("@/utils/pro/membership", () => ({
  getMembershipView: async () => ({ isHidden: false }),
}));
jest.mock("@/utils/email/sendgrid-client", () => ({
  getUncachableSendGridClient: jest.fn(),
}));
jest.mock("@/utils/server/content-moderation", () => ({
  assertPublicEventAllowed: async () => {},
  setModerationDecisionStore: jest.fn(),
}));
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  SimplePool,
  type EventTemplate,
} from "nostr-tools";
import { calendarClient } from "@/utils/calendar/client";
import { matchesMcpRequestProof } from "@/utils/mcp/request-proof";
const secret = generateSecretKey();
const seller = getPublicKey(secret),
  series = seriesSchema.parse({
    id: "tour",
    title: "Farm tour",
    start: "2030-03-09T11:00",
    end: "2030-03-09T13:00",
    zone: "America/Los_Angeles",
    capacity: 1,
    repeat: "daily",
    count: 3,
    links: [{ label: "Meet", url: "https://example.org" }],
    questions: [{ label: "Name", required: true }],
  });
const slots = expand(series, 0),
  first = slots[0]!;
test("wall time survives DST and exceptions preserve coordinates", () => {
  expect(slots[1]!.from - first.from).toBe(23 * 3600);
  expect(expand({ ...series, exceptions: { 1: null } }, 0)[1]?.key).toEqual(
    "tour.2"
  );
  expect(expand({ ...series, blocked: ["2030-03-09"] }, 0)).toHaveLength(2);
  const e = calendarEvent(first, 1);
  expect(e.tags).toContainEqual(["D", String(Math.floor(first.from / 86400))]);
  expect(parseCalendar(e)).toMatchObject({
    title: series.title,
    zone: series.zone,
    links: ["https://example.org"],
  });
  expect(JSON.stringify(e)).not.toContain("Name");
  const calendar = pendingEvents(seller, slots, {}, 1).at(-1)!;
  expect(parseCalendar(calendar)?.references).toHaveLength(3);
  expect(parseCalendar(rsvp(first, seller, "accepted", "demo"))).toMatchObject({
    status: "accepted",
  });
});
test("overnight stays compete for the same capacity but checkout frees it", () => {
  const stays = expand(
    { ...series, start: "2030-03-09", end: "2030-03-11" },
    0
  );
  const booked = [stays[0] as unknown as Booking];
  expect(remaining(stays[1]!, booked)).toBe(0);
  expect(remaining(stays[2]!, booked)).toBe(1);
  expect(calendarEvent(stays[0]!, 1).kind).toBe(31922);
});
test("failed reminder retries and successful or cancelled reminders are not resent", async () => {
  const send = jest.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  const b = { offsets: [10, 5], from: 1000 } as Booking;
  for (const t of [399, 400, 410, 460, 461]) await notify(b, t, send);
  expect(b.offsets).toEqual([5]);
  b.cancelled = true;
  await notify(b, 800, send);
  expect(send).toHaveBeenCalledTimes(2);
});
test("CLI calendar reads are public", async () => {
  const fetchImpl = jest.fn().mockResolvedValue(new Response("{}"));
  expect(
    await main(["calendar", "list", "--seller", seller], {
      fetchImpl,
      env: {},
      stdout: () => {},
    })
  ).toBe(0);
  expect(JSON.parse(fetchImpl.mock.calls[0]![1].body)).toEqual({
    input: { action: "list", seller },
  });
});
(process.env.CALENDAR_TEST_DATABASE_URL ? test : test.skip)(
  "real postgres: last place, replay, private guest changes, ownership and cancellation",
  async () => {
    process.env.DATABASE_URL = process.env.CALENDAR_TEST_DATABASE_URL;
    const call = (action: string, data = {}, owner?: string) =>
      act({ seller, action, ...data }, owner, seller) as Promise<any>;
    try {
      await expect(call("dashboard", {}, "wrong")).rejects.toThrow("Seller");
      await call("save", { series: [series], design: {}, version: 0 }, seller);
      const publish = jest
        .spyOn(SimplePool.prototype, "publish")
        .mockImplementation(() => [Promise.resolve("ok")]);
      try {
        const dashboard = await call("dashboard", {}, seller);
        const signed = dashboard.pending.map((t: EventTemplate) =>
          finalizeEvent(t, secret)
        );
        expect((await call("publish", { signed }, seller)).pending).toEqual([]);
        expect(publish).toHaveBeenCalledTimes(4);
        const updated = await call(
          "save",
          {
            series: [{ ...series, exceptions: { 2: null } }],
            design: {},
            version: 1,
          },
          seller
        );
        expect(updated.pending.map((e: EventTemplate) => e.kind)).toEqual([
          5, 31924,
        ]);
      } finally {
        publish.mockRestore();
      }
      const tokens = [
        randomBytes(32).toString("hex"),
        randomBytes(32).toString("hex"),
      ];
      const book = (token: string) =>
        call("book", {
          token,
          key: first.key,
          from: first.from,
          answers: ["guest name"],
        });
      const results = await Promise.allSettled(tokens.map(book));
      expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
      const token = tokens[results.findIndex((x) => x.status === "fulfilled")]!;
      const replay = await book(token);
      expect(replay.booking.answers[0].value).toBe("guest name");
      expect(JSON.stringify(await call("list"))).not.toContain("guest name");
      expect((await call("dashboard", {}, seller)).bookings).toHaveLength(1);
      await expect(
        call("change", {
          token,
          offsets: [5],
          contact: "test@example.com",
          consent: true,
        })
      ).rejects.toThrow("Verify");
      await call("change", {
        token,
        key: slots[1]!.key,
        from: slots[1]!.from,
        answers: ["guest name"],
      });
      expect((await call("list")).slots[0].available).toBe(1);
      const send = jest.fn().mockResolvedValue(true);
      (getUncachableSendGridClient as jest.Mock).mockResolvedValue({
        client: { send },
        fromEmail: "sender@example.org",
      });
      process.env.REPLIT_CONNECTORS_HOSTNAME = "example.invalid";
      const consent = {
        contact: `test-${seller.slice(0, 16)}@example.org`,
        consent: true,
        token,
      };
      await call("code", consent);
      const code = send.mock.calls[0]![0].text.match(/[0-9]{8}/)[0];
      await call("change", { ...consent, offsets: [60, 15], code });
      const clock = jest
        .spyOn(Date, "now")
        .mockReturnValue((slots[1]!.from - 3500) * 1000 + 567);
      try {
        await Promise.all([processReminders(), processReminders()]);
        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[1]![0].text).toContain("Farm tour");
        await call("change", { token, offsets: [] });
        clock.mockReturnValue((slots[1]!.from - 600) * 1000);
        await processReminders();
        expect(send).toHaveBeenCalledTimes(2);
      } finally {
        clock.mockRestore();
      }
      await call("cancel", { token });
      expect((await call("manage", { token })).booking.cancelled).toBe(true);
    } finally {
      await getDbPool().query("DELETE FROM seller_calendars WHERE seller=$1", [
        seller,
      ]);
      await getDbPool().end();
    }
  },
  60000
);
test("MCP denies owner operations to a shopping agent", async () => {
  const { registerCalendar } = await import("@/mcp/tools/calendar");
  const registerTool = jest.fn();
  registerCalendar(
    { registerTool } as any,
    { audience: "shopping", permissions: "full_access", pubkey: seller } as any
  );
  expect(registerTool.mock.calls[0]?.[0]).toBe("stall_calendar");
  const result = await registerTool.mock.calls[0]![2]({
    seller,
    action: "dashboard",
  });
  expect(result.isError).toBe(true);
});

test("web and mobile sign the complete seller request without signing guest answers", async () => {
  const fetch = jest
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response("{}"));
  const sign = jest.fn(async (t: EventTemplate) => finalizeEvent(t, secret));
  try {
    const client = calendarClient(seller, sign);
    await client("save", { series: [series], version: 0, design: {} });
    const { input, signedEvent } = JSON.parse(
      String(fetch.mock.calls[0]![1]!.body)
    );
    const proof = (body: unknown) => ({
      action: "calendar",
      method: "POST" as const,
      path: "/api/calendar",
      pubkey: seller,
      fields: { payload: JSON.stringify(body) },
    });
    expect(matchesMcpRequestProof(signedEvent, proof(input))).toBe(true);
    expect(
      matchesMcpRequestProof(signedEvent, proof({ ...input, version: 3 }))
    ).toBe(false);
    await client("book", { answers: ["private"] });
    expect(sign).toHaveBeenCalledTimes(1);
  } finally {
    fetch.mockRestore();
  }
});
test.each(["rsvp", "publish"])(
  "reject malformed signed %s events at validation",
  async (action) => {
    await expect(
      act({ action, seller, signed: [{}] }, seller, "test")
    ).rejects.toMatchObject({ name: "ZodError" });
  }
);
