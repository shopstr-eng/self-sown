/** @jest-environment node */
import sharp from "sharp";
import { getAnthropicClient } from "@/utils/assistant/llm";
import { safeFetch } from "@/utils/url-safety";
import {
  assessPublicEvent,
  assessPublicUpload,
  assertPublicEventAllowed,
  filterAllowedPublicEvents,
  publicMediaUrls,
} from "@/utils/server/content-moderation";

jest.mock("@/utils/assistant/llm", () => ({
  getAnthropicClient: jest.fn(),
  ASSISTANT_MODEL: "test-model",
}));
jest.mock("@/utils/url-safety", () => ({ safeFetch: jest.fn() }));

const create = jest.fn();
let sequence = 0;
const event = (content: string, kind = 30402, tags: string[][] = []) => ({
  // Unique payloads keep tests independent of the production digest cache.
  content, kind, tags: [...tags, ["test", String(++sequence)]],
});
const decision = (value: string) => ({
  stop_reason: "end_turn",
  content: [{ type: "text", text: JSON.stringify({ decision: value }) }],
});

beforeEach(() => {
  jest.clearAllMocks();
  (getAnthropicClient as jest.Mock).mockResolvedValue({ messages: { create } });
  create.mockResolvedValue(decision("allow"));
});

test.each([
  "pornographic sexual services",
  "stolen goods and illegal drug sales",
  "graphic real-world torture footage",
])("withholds provider-rejected material: %s", async (text) => {
  create.mockResolvedValue(decision("reject"));
  await expect(assertPublicEventAllowed(event(text))).rejects.toThrow("prohibited");
});

test.each([
  "Fresh local milk and pasture-raised meat cuts",
  "Handwoven baskets and handmade pottery",
  "Educational discussion of farm food safety and legal compliance",
])("admits assessed ordinary commerce: %s", async (text) => {
  await expect(assessPublicEvent(event(text))).resolves.toBe(true);
  expect(create.mock.calls[0][0].system).toContain("Do not infer unlawful");
});

test.each([0, 1, 1111, 30019, 30023, 30402, 31555, 34550])(
  "assesses public event kind %s", async (kind) => {
    create.mockResolvedValue(decision("reject"));
    const content = [0, 30019].includes(kind) ? '{"name":"unsafe"}' : "unsafe";
    await expect(assessPublicEvent(event(content, kind))).resolves.toBe(false);
    expect(create).toHaveBeenCalledTimes(1);
  }
);

test("keeps private messages and payment events out of the classifier", async () => {
  const privateEvent = event("encrypted payload", 1059);
  await expect(assessPublicEvent(privateEvent)).resolves.toBe(true);
  expect(getAnthropicClient).not.toHaveBeenCalled();
});

test.each(["unassessable", "unknown"])("withholds %s decisions", async (value) => {
  create.mockResolvedValue(decision(value));
  await expect(assessPublicEvent(event(value))).resolves.toBe(false);
});

test("withholds when the provider is missing, offline, truncated or malformed", async () => {
  (getAnthropicClient as jest.Mock).mockResolvedValueOnce(null);
  await expect(assessPublicEvent(event("missing"))).resolves.toBe(false);
  create.mockRejectedValueOnce(new Error("offline"));
  await expect(assessPublicEvent(event("offline"))).resolves.toBe(false);
  create.mockResolvedValueOnce({ ...decision("allow"), stop_reason: "max_tokens" });
  await expect(assessPublicEvent(event("truncated"))).resolves.toBe(false);
  create.mockResolvedValueOnce({ stop_reason: "end_turn", content: [{ type: "text", text: "yes" }] });
  await expect(assessPublicEvent(event("malformed"))).resolves.toBe(false);
});

test("does not trust a forged/reused event id for assessment caching", async () => {
  const safe = { ...event("farm eggs"), id: "same-id" };
  await expect(assessPublicEvent(safe)).resolves.toBe(true);
  create.mockResolvedValue(decision("reject"));
  await expect(assessPublicEvent({ ...safe, content: "prohibited edit" })).resolves.toBe(false);
  await expect(assessPublicEvent({ ...safe, tags: [["title", "prohibited edit"]] })).resolves.toBe(false);
});

test("filters both rejected and unassessable events from mixed public reads", async () => {
  create.mockResolvedValueOnce(decision("allow")).mockResolvedValueOnce(decision("reject"))
    .mockResolvedValueOnce(decision("unassessable"));
  const events = [event("eggs"), event("rejected"), event("uncertain"), event("private", 7375)];
  await expect(filterAllowedPublicEvents(events)).resolves.toEqual([events[0], events[3]]);
});

test("collects profile, page-builder, listing and Markdown media", () => {
  expect(publicMediaUrls(event(JSON.stringify({
    picture: "https://media.example/avatar",
    storefront: { sections: [{ galleryImages: ["https://media.example/gallery"] }] },
  }), 30019, [["image", "https://media.example/listing"]]))).toEqual([
    "https://media.example/avatar", "https://media.example/gallery", "https://media.example/listing",
  ]);
  expect(publicMediaUrls(event("![farm](https://media.example/photo)", 30023)))
    .toEqual(["https://media.example/photo"]);
});

test.each<{ tags: string[][] }>([
  { tags: [["content-warning", "adult"]] },
  { tags: [["image", "data:image/png;base64,AAAA"]] },
  { tags: [["image", "file:///private/photo.jpg"]] },
])("withholds explicitly sensitive or unsupported media tags", async ({ tags }) => {
  await expect(assessPublicEvent(event("content", 30402, tags))).resolves.toBe(false);
  expect(create).not.toHaveBeenCalled();
});

test.each([
  "https://media.example/footage.mp4",
  "![image][reference]\n[reference]: https://media.example/photo",
  '<iframe src="https://video.example/embed"></iframe>',
  '<img srcset="https://media.example/other.jpg 2x" src="https://media.example/main.jpg">',
])("withholds unassessable embeds: %s", async (content) => {
  await expect(assessPublicEvent(event(content, 30023))).resolves.toBe(false);
  expect(create).not.toHaveBeenCalled();
});

test("fetches every image through the SSRF guard and withholds inaccessible images", async () => {
  (safeFetch as jest.Mock).mockRejectedValue(new Error("unsafe host"));
  await expect(assessPublicEvent(event("food", 30402, [["image", "http://127.0.0.1/photo"]])))
    .resolves.toBe(false);
  expect(safeFetch).toHaveBeenCalledWith("http://127.0.0.1/photo", expect.any(Object));
  expect(create).not.toHaveBeenCalled();
});

test("extracts extensionless variant images using the listing tag schema", () => {
  expect(publicMediaUrls(event("Farm eggs", 30402, [
    ["variant", "Dozen", "https://media.example/variant-image"],
    ["variant", "Half dozen"],
  ]))).toEqual(["https://media.example/variant-image"]);
});

test.each(["rejected", "inaccessible"])(
  "withholds ingestion and public reads when an extensionless variant image is %s",
  async (outcome) => {
    const url = `https://media.example/variant-${outcome}`;
    const listing = event("Ordinary farm eggs", 30402, [["variant", "Dozen", url]]);
    if (outcome === "inaccessible") {
      (safeFetch as jest.Mock).mockRejectedValueOnce(new Error("Media unavailable"));
    } else {
      const bytes = await sharp({ create: {
        width: 2, height: 2, channels: 3, background: "#aaffaa",
      } }).png().toBuffer();
      (safeFetch as jest.Mock).mockResolvedValueOnce(
        new Response(Uint8Array.from(bytes), { headers: { "content-type": "image/png" } })
      );
      create.mockResolvedValueOnce(decision("reject"));
    }
    await expect(assertPublicEventAllowed(listing)).rejects.toThrow("prohibited");
    await expect(filterAllowedPublicEvents([listing])).resolves.toEqual([]);
    expect(safeFetch).toHaveBeenCalledWith(url, expect.any(Object));
    if (outcome === "rejected") {
      expect(create.mock.calls[0][0].messages[0].content[1]).toEqual(
        expect.objectContaining({ type: "image", source: expect.objectContaining({ type: "base64" }) })
      );
    } else {
      expect(create).not.toHaveBeenCalled();
    }
  }
);

test("checks image bytes, not filename or MIME claims, before upload", async () => {
  await expect(assessPublicUpload(Buffer.from("not an image"), "image/png")).resolves.toBe(false);
  expect(create).not.toHaveBeenCalled();
  const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#ffeeaa" } }).png().toBuffer();
  await expect(assessPublicUpload(bytes, "image/png")).resolves.toBe(true);
  expect(create.mock.calls[0][0].messages[0].content[0].source.media_type).toBe("image/jpeg");
  create.mockResolvedValue(decision("reject"));
  const other = await sharp({ create: { width: 3, height: 3, channels: 3, background: "#ffaaaa" } }).png().toBuffer();
  await expect(assessPublicUpload(other, "image/png")).resolves.toBe(false);
});

test("withholds oversized and unsupported media without model work", async () => {
  await expect(assessPublicUpload(Buffer.alloc(5 * 1024 * 1024 + 1), "image/jpeg")).resolves.toBe(false);
  await expect(assessPublicUpload(Buffer.from("GIF89a"), "image/gif")).resolves.toBe(false);
  await expect(assessPublicEvent(event("x".repeat(60_001)))).resolves.toBe(false);
  expect(create).not.toHaveBeenCalled();
});
