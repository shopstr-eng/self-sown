/** @jest-environment node */
import sharp from "sharp";
import { getLlmClient } from "@/utils/assistant/llm";
import { safeFetch } from "@/utils/url-safety";
import {
  assessPublicEvent,
  assessPublicUpload,
  assertPublicEventAllowed,
  filterAllowedPublicEvents,
  publicMediaUrls,
  setModerationDecisionStore,
} from "@/utils/server/content-moderation";

jest.mock("@/utils/assistant/llm", () => ({
  getLlmClient: jest.fn(),
  llmModel: () => "test-model",
  isResponseFormatUnsupported: (error: unknown) =>
    /response_format|json_object/i.test(
      error instanceof Error ? error.message : String(error)
    ),
  completionText: (result: {
    choices?: Array<{ message?: { content?: string } }>;
  }) => result.choices?.[0]?.message?.content ?? "",
}));
jest.mock("@/utils/url-safety", () => ({ safeFetch: jest.fn() }));

const create = jest.fn();
let sequence = 0;
const event = (content: string, kind = 30402, tags: string[][] = []) => ({
  // Unique payloads keep tests independent of the production digest cache.
  content,
  kind,
  tags: [...tags, ["test", String(++sequence)]],
});
const decision = (value: string) => ({
  choices: [
    {
      finish_reason: "stop",
      message: { content: JSON.stringify({ decision: value }) },
    },
  ],
});
const llmClient = { chat: { completions: { create } } };

beforeEach(() => {
  jest.clearAllMocks();
  (getLlmClient as jest.Mock).mockResolvedValue(llmClient);
  create.mockResolvedValue(decision("allow"));
});

test.each([
  "pornographic sexual services",
  "stolen goods and illegal drug sales",
  "graphic real-world torture footage",
])("withholds provider-rejected material: %s", async (text) => {
  create.mockResolvedValue(decision("reject"));
  await expect(assertPublicEventAllowed(event(text))).rejects.toThrow(
    "prohibited"
  );
});

test.each([
  "Fresh local milk and pasture-raised meat cuts",
  "Handwoven baskets and handmade pottery",
  "Educational discussion of farm food safety and legal compliance",
])("admits assessed ordinary commerce: %s", async (text) => {
  await expect(assessPublicEvent(event(text))).resolves.toBe(true);
  expect(create.mock.calls[0][0].messages[0].content).toContain(
    "Do not infer unlawful"
  );
});

test.each([0, 1, 1111, 30019, 30023, 30402, 31555, 34550])(
  "assesses public event kind %s",
  async (kind) => {
    create.mockResolvedValue(decision("reject"));
    const content = [0, 30019].includes(kind) ? '{"name":"unsafe"}' : "unsafe";
    await expect(assessPublicEvent(event(content, kind))).resolves.toBe(false);
    expect(create).toHaveBeenCalledTimes(1);
  }
);

test("assesses listings whose older clients published numeric tag values", async () => {
  // e.g. ["shipping", "Added Cost/Pickup", 3, "USD"] on real food listings.
  const listing = {
    kind: 30402,
    content: "Raw goat milk from our farm",
    tags: [
      ["title", "Raw Goat Milk"],
      ["shipping", "Added Cost/Pickup", 3, "USD"],
      ["test", String(++sequence)],
    ],
  } as unknown as ReturnType<typeof event>;
  await expect(assessPublicEvent(listing)).resolves.toBe(true);
  expect(create).toHaveBeenCalledTimes(1);
});

test("still withholds non-scalar or non-finite tag values without model work", async () => {
  for (const bad of [null, { a: 1 }, Number.NaN]) {
    const listing = {
      kind: 30402,
      content: "x",
      tags: [
        ["shipping", bad],
        ["test", String(++sequence)],
      ],
    } as unknown as ReturnType<typeof event>;
    await expect(assessPublicEvent(listing)).resolves.toBe(false);
  }
  expect(create).not.toHaveBeenCalled();
});

test("keeps private messages and payment events out of the classifier", async () => {
  const privateEvent = event("encrypted payload", 1059);
  await expect(assessPublicEvent(privateEvent)).resolves.toBe(true);
  expect(getLlmClient).not.toHaveBeenCalled();
});

test.each(["unassessable", "unknown"])(
  "withholds %s decisions",
  async (value) => {
    create.mockResolvedValue(decision(value));
    await expect(assessPublicEvent(event(value))).resolves.toBe(false);
  }
);

test("withholds when the provider is missing, offline, truncated or malformed", async () => {
  (getLlmClient as jest.Mock).mockResolvedValueOnce(null);
  await expect(assessPublicEvent(event("missing"))).resolves.toBe(false);
  create.mockRejectedValueOnce(new Error("offline"));
  await expect(assessPublicEvent(event("offline"))).resolves.toBe(false);
  create.mockResolvedValueOnce({
    choices: [
      {
        finish_reason: "length",
        message: { content: JSON.stringify({ decision: "allow" }) },
      },
    ],
  });
  await expect(assessPublicEvent(event("truncated"))).resolves.toBe(false);
  create.mockResolvedValueOnce({
    choices: [{ finish_reason: "stop", message: { content: "yes" } }],
  });
  await expect(assessPublicEvent(event("malformed"))).resolves.toBe(false);
});

test("does not trust a forged/reused event id for assessment caching", async () => {
  const safe = { ...event("farm eggs"), id: "same-id" };
  await expect(assessPublicEvent(safe)).resolves.toBe(true);
  create.mockResolvedValue(decision("reject"));
  await expect(
    assessPublicEvent({ ...safe, content: "prohibited edit" })
  ).resolves.toBe(false);
  await expect(
    assessPublicEvent({ ...safe, tags: [["title", "prohibited edit"]] })
  ).resolves.toBe(false);
});

test("filters both rejected and unassessable events from mixed public reads", async () => {
  create
    .mockResolvedValueOnce(decision("allow"))
    .mockResolvedValueOnce(decision("reject"))
    .mockResolvedValueOnce(decision("unassessable"));
  const events = [
    event("eggs"),
    event("rejected"),
    event("uncertain"),
    event("private", 7375),
  ];
  await expect(filterAllowedPublicEvents(events)).resolves.toEqual([
    events[0],
    events[3],
  ]);
});

test("collects profile, page-builder, listing and Markdown media", () => {
  expect(
    publicMediaUrls(
      event(
        JSON.stringify({
          picture: "https://media.example/avatar",
          storefront: {
            sections: [{ galleryImages: ["https://media.example/gallery"] }],
          },
        }),
        30019,
        [["image", "https://media.example/listing"]]
      )
    )
  ).toEqual([
    "https://media.example/avatar",
    "https://media.example/gallery",
    "https://media.example/listing",
  ]);
  expect(
    publicMediaUrls(event("![farm](https://media.example/photo)", 30023))
  ).toEqual(["https://media.example/photo"]);
});

test.each<{ tags: string[][] }>([
  { tags: [["content-warning", "adult"]] },
  { tags: [["image", "data:image/png;base64,AAAA"]] },
  { tags: [["image", "file:///private/photo.jpg"]] },
])(
  "withholds explicitly sensitive or unsupported media tags",
  async ({ tags }) => {
    await expect(
      assessPublicEvent(event("content", 30402, tags))
    ).resolves.toBe(false);
    expect(create).not.toHaveBeenCalled();
  }
);

test.each([
  "https://media.example/footage.mp4",
  "![image][reference]\n[reference]: https://media.example/photo",
  '<iframe src="https://video.example/embed"></iframe>',
  '<img srcset="https://media.example/other.jpg 2x" src="https://media.example/main.jpg">',
])("withholds unassessable embeds: %s", async (content) => {
  await expect(assessPublicEvent(event(content, 30023))).resolves.toBe(false);
  expect(create).not.toHaveBeenCalled();
});

test("social links and platform post embeds do not withhold a storefront", async () => {
  const storefront = event(
    JSON.stringify({
      name: "Goat farm",
      storefront: {
        sections: [
          {
            type: "social_posts",
            socialPosts: [
              {
                platform: "instagram",
                url: "https://www.instagram.com/reel/abc/",
              },
              {
                platform: "youtube",
                url: "https://www.youtube.com/watch?v=abc",
              },
            ],
          },
        ],
        footer: {
          socialLinks: [
            { platform: "tiktok", url: "tiktok.com/@farm" },
            { platform: "youtube", url: "https://www.youtube.com/@farm" },
          ],
        },
      },
    }),
    30019
  );
  expect(publicMediaUrls(storefront)).toEqual([]);
  await expect(assessPublicEvent(storefront)).resolves.toBe(true);
  expect(create.mock.calls[0][0].messages[1].content[0].text).toContain(
    "instagram.com/reel/abc"
  );
});

test("still withholds arbitrary HTML embed sections", async () => {
  await expect(
    assessPublicEvent(
      event(
        JSON.stringify({
          storefront: {
            sections: [{ type: "embed", html: "<script></script>" }],
          },
        }),
        30019
      )
    )
  ).resolves.toBe(false);
  expect(create).not.toHaveBeenCalled();
});

test("follows media redirects (Blossom/CDN) through the SSRF guard", async () => {
  const bytes = await sharp({
    create: { width: 2, height: 2, channels: 3, background: "#aabbcc" },
  })
    .png()
    .toBuffer();
  (safeFetch as jest.Mock).mockResolvedValueOnce(
    new Response(Uint8Array.from(bytes), {
      headers: { "content-type": "image/png" },
    })
  );
  await expect(
    assessPublicEvent(
      event('{"picture":"https://npub1x.blossom.band/a.jpg"}', 0)
    )
  ).resolves.toBe(true);
  expect(safeFetch).toHaveBeenCalledWith(
    "https://npub1x.blossom.band/a.jpg",
    expect.objectContaining({ followRedirects: true })
  );
});

// The repo's sharp type stub only covers the calls production code uses.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const looseSharp = sharp as unknown as (...args: any[]) => any;

test("assesses large published images (over the upload cap) after downscaling", async () => {
  const big = await looseSharp({
    create: {
      width: 2000,
      height: 2000,
      channels: 3,
      noise: { type: "gaussian", mean: 128, sigma: 60 },
    },
  })
    .png({ compressionLevel: 0 })
    .toBuffer();
  expect(big.length).toBeGreaterThan(5 * 1024 * 1024);
  (safeFetch as jest.Mock).mockResolvedValueOnce(
    new Response(Uint8Array.from(big), {
      headers: { "content-type": "image/png" },
    })
  );
  await expect(
    assessPublicEvent(
      event('{"banner":"https://media.example/banner.png"}', 30019)
    )
  ).resolves.toBe(true);
  expect(create.mock.calls[0][0].messages[1].content[1].image_url.url).toMatch(
    /^data:image\/jpeg;base64,/
  );
});

test("assesses still GIF profile pictures but withholds animated ones", async () => {
  const still = await looseSharp({
    create: { width: 4, height: 4, channels: 3, background: "#ccddee" },
  })
    .gif()
    .toBuffer();
  (safeFetch as jest.Mock).mockResolvedValueOnce(
    new Response(Uint8Array.from(still), {
      headers: { "content-type": "image/gif" },
    })
  );
  await expect(
    assessPublicEvent(event('{"picture":"https://media.example/still.gif"}', 0))
  ).resolves.toBe(true);
  const frame = {
    create: {
      width: 4,
      height: 4,
      channels: 3 as const,
      background: "#000000",
    },
  };
  const animated = await looseSharp(
    [
      await sharp(frame).png().toBuffer(),
      await sharp({ create: { ...frame.create, background: "#ffffff" } })
        .png()
        .toBuffer(),
    ],
    { join: { animated: true } }
  )
    .gif()
    .toBuffer();
  (safeFetch as jest.Mock).mockResolvedValueOnce(
    new Response(Uint8Array.from(animated), {
      headers: { "content-type": "image/gif" },
    })
  );
  await expect(
    assessPublicEvent(event('{"picture":"https://media.example/anim.gif"}', 0))
  ).resolves.toBe(false);
  expect(create).toHaveBeenCalledTimes(1);
});

test("fetches every image through the SSRF guard and withholds inaccessible images", async () => {
  (safeFetch as jest.Mock).mockRejectedValue(new Error("unsafe host"));
  await expect(
    assessPublicEvent(
      event("food", 30402, [["image", "http://127.0.0.1/photo"]])
    )
  ).resolves.toBe(false);
  expect(safeFetch).toHaveBeenCalledWith(
    "http://127.0.0.1/photo",
    expect.any(Object)
  );
  expect(create).not.toHaveBeenCalled();
});

test("extracts extensionless variant images using the listing tag schema", () => {
  expect(
    publicMediaUrls(
      event("Farm eggs", 30402, [
        ["variant", "Dozen", "https://media.example/variant-image"],
        ["variant", "Half dozen"],
      ])
    )
  ).toEqual(["https://media.example/variant-image"]);
});

test.each(["rejected", "inaccessible"])(
  "withholds ingestion and public reads when an extensionless variant image is %s",
  async (outcome) => {
    const url = `https://media.example/variant-${outcome}`;
    const listing = event("Ordinary farm eggs", 30402, [
      ["variant", "Dozen", url],
    ]);
    if (outcome === "inaccessible") {
      (safeFetch as jest.Mock).mockRejectedValueOnce(
        new Error("Media unavailable")
      );
    } else {
      const bytes = await sharp({
        create: {
          width: 2,
          height: 2,
          channels: 3,
          background: "#aaffaa",
        },
      })
        .png()
        .toBuffer();
      (safeFetch as jest.Mock).mockResolvedValueOnce(
        new Response(Uint8Array.from(bytes), {
          headers: { "content-type": "image/png" },
        })
      );
      create.mockResolvedValueOnce(decision("reject"));
    }
    await expect(assertPublicEventAllowed(listing)).rejects.toThrow(
      "prohibited"
    );
    await expect(filterAllowedPublicEvents([listing])).resolves.toEqual([]);
    expect(safeFetch).toHaveBeenCalledWith(url, expect.any(Object));
    if (outcome === "rejected") {
      expect(create.mock.calls[0][0].messages[1].content[1]).toEqual(
        expect.objectContaining({
          type: "image_url",
          image_url: expect.objectContaining({
            url: expect.stringMatching(/^data:image\/jpeg;base64,/),
          }),
        })
      );
    } else {
      expect(create).not.toHaveBeenCalled();
    }
  }
);

test("checks image bytes, not filename or MIME claims, before upload", async () => {
  await expect(
    assessPublicUpload(Buffer.from("not an image"), "image/png")
  ).resolves.toBe(false);
  expect(create).not.toHaveBeenCalled();
  const bytes = await sharp({
    create: { width: 2, height: 2, channels: 3, background: "#ffeeaa" },
  })
    .png()
    .toBuffer();
  await expect(assessPublicUpload(bytes, "image/png")).resolves.toBe(true);
  expect(create.mock.calls[0][0].messages[1].content[0].image_url.url).toMatch(
    /^data:image\/jpeg;base64,/
  );
  create.mockResolvedValue(decision("reject"));
  const other = await sharp({
    create: { width: 3, height: 3, channels: 3, background: "#ffaaaa" },
  })
    .png()
    .toBuffer();
  await expect(assessPublicUpload(other, "image/png")).resolves.toBe(false);
});

test("assesses PDF uploads from extracted text and withholds empty PDFs", async () => {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const readable = await PDFDocument.create();
  const page = readable.addPage();
  const font = await readable.embedFont(StandardFonts.Helvetica);
  page.drawText("Pasture eggs from our farm", {
    x: 50,
    y: 700,
    font,
    size: 12,
  });
  const readableBytes = Buffer.from(await readable.save());
  await expect(
    assessPublicUpload(readableBytes, "application/pdf")
  ).resolves.toBe(true);
  expect(create.mock.calls[0][0].messages[1].content[0].text).toContain(
    "Pasture eggs from our farm"
  );

  const empty = await PDFDocument.create();
  empty.addPage();
  const emptyBytes = Buffer.from(await empty.save());
  create.mockClear();
  await expect(assessPublicUpload(emptyBytes, "application/pdf")).resolves.toBe(
    false
  );
  expect(create).not.toHaveBeenCalled();
});

test("falls back to plain JSON parsing when response_format is unsupported", async () => {
  create
    .mockRejectedValueOnce(new Error("response_format is not supported"))
    .mockResolvedValueOnce(decision("allow"));
  await expect(assessPublicEvent(event("farm eggs fallback"))).resolves.toBe(
    true
  );
  expect(create).toHaveBeenCalledTimes(2);
  expect(create.mock.calls[0][0].response_format).toEqual({
    type: "json_object",
  });
  expect(create.mock.calls[1][0].response_format).toBeUndefined();
});

test("withholds oversized and unsupported media without model work", async () => {
  await expect(
    assessPublicUpload(Buffer.alloc(5 * 1024 * 1024 + 1), "image/jpeg")
  ).resolves.toBe(false);
  await expect(
    assessPublicUpload(Buffer.from("GIF89a"), "image/gif")
  ).resolves.toBe(false);
  await expect(assessPublicEvent(event("x".repeat(60_001)))).resolves.toBe(
    false
  );
  expect(create).not.toHaveBeenCalled();
});

describe("durable decisions", () => {
  type Row = { allowed: boolean; recheckAt: number };
  const makeStore = (rows = new Map<string, Row>()) => ({
    rows,
    loadDecisions: jest.fn(
      async (keys: string[]) =>
        new Map([...rows].filter(([key]) => keys.includes(key)))
    ),
    saveDecision: jest.fn(
      async (key: string, _v: string, outcome: string, recheckAt: number) => {
        const existing = rows.get(key);
        // Mirrors the real store: a failure only postpones an existing answer,
        // and is stored as a short-lived "withheld" when there is none.
        if (outcome === "failed")
          rows.set(key, { allowed: existing?.allowed ?? false, recheckAt });
        else rows.set(key, { allowed: outcome === "allowed", recheckAt });
      }
    ),
  });
  afterEach(() => setModerationDecisionStore(null));
  const flush = () => new Promise((resolve) => setImmediate(resolve));

  test("persists an approval and reuses it from another server instance", async () => {
    const store = makeStore();
    setModerationDecisionStore(store);
    const listing = event("Pasture eggs");
    await expect(assessPublicEvent(listing)).resolves.toBe(true);
    expect(store.saveDecision).toHaveBeenCalledWith(
      expect.stringMatching(/^event:/),
      expect.any(String),
      "allowed",
      expect.any(Number)
    );
    expect(create).toHaveBeenCalledTimes(1);

    jest.resetModules();
    const fresh = await import("@/utils/server/content-moderation");
    fresh.setModerationDecisionStore(makeStore(store.rows));
    await expect(fresh.filterAllowedPublicEvents([listing])).resolves.toEqual([
      listing,
    ]);
    expect(create).toHaveBeenCalledTimes(1);
  });

  test("serves a stored rejection to readers without another model call", async () => {
    const store = makeStore();
    setModerationDecisionStore(store);
    create.mockResolvedValue(decision("reject"));
    const bad = event("prohibited");
    await expect(assessPublicEvent(bad)).resolves.toBe(false);
    expect(store.saveDecision).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.any(String),
      "rejected",
      expect.any(Number)
    );

    jest.resetModules();
    const fresh = await import("@/utils/server/content-moderation");
    fresh.setModerationDecisionStore(makeStore(store.rows));
    await expect(fresh.filterAllowedPublicEvents([bad])).resolves.toEqual([]);
    expect(create).toHaveBeenCalledTimes(1);
  });

  test("publishing re-checks a stored rejection instead of trusting it", async () => {
    const store = makeStore();
    setModerationDecisionStore(store);
    create.mockResolvedValueOnce(decision("reject"));
    const listing = event("borderline then fine");
    await expect(assessPublicEvent(listing)).resolves.toBe(false);
    await expect(assertPublicEventAllowed(listing)).resolves.toBeUndefined();
    expect(create).toHaveBeenCalledTimes(2);
  });

  test("a transient failure never revokes a stored approval", async () => {
    const store = makeStore();
    setModerationDecisionStore(store);
    create.mockRejectedValueOnce(new Error("offline"));
    await expect(assessPublicEvent(event("offline"))).resolves.toBe(false);
    expect(store.saveDecision).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.any(String),
      "failed",
      expect.any(Number)
    );
  });

  test("a failure is withheld briefly instead of re-assessed on every read", async () => {
    const store = makeStore();
    setModerationDecisionStore(store);
    create.mockRejectedValueOnce(new Error("offline"));
    const profile = event('{"name":"Farm"}', 0);
    await expect(filterAllowedPublicEvents([profile])).resolves.toEqual([]);
    const [row] = [...store.rows.values()];
    expect(row?.allowed).toBe(false);
    expect(row!.recheckAt - Date.now()).toBeLessThanOrEqual(3 * 60_000);
    // Repeated reads don't hammer the model or the media host.
    await expect(filterAllowedPublicEvents([profile])).resolves.toEqual([]);
    expect(create).toHaveBeenCalledTimes(1);
    // Publishing re-checks it right away.
    await expect(assertPublicEventAllowed(profile)).resolves.toBeUndefined();
    expect(create).toHaveBeenCalledTimes(2);
  });

  test("a failure never revokes an approval stored earlier", async () => {
    const store = makeStore();
    setModerationDecisionStore(store);
    const listing = event("approved then offline");
    await expect(assessPublicEvent(listing)).resolves.toBe(true);
    const [key] = [...store.rows.keys()];
    store.rows.set(key!, { allowed: true, recheckAt: Date.now() - 1 });
    jest.resetModules();
    const llm = await import("@/utils/assistant/llm");
    (llm.getLlmClient as jest.Mock).mockResolvedValue(llmClient);
    const fresh = await import("@/utils/server/content-moderation");
    fresh.setModerationDecisionStore(store);
    create.mockRejectedValueOnce(new Error("offline"));
    await expect(fresh.filterAllowedPublicEvents([listing])).resolves.toEqual([
      listing,
    ]);
    await flush();
    await flush();
    expect(store.rows.get(key!)?.allowed).toBe(true);
  });

  test("re-checks due decisions in the background while serving the stored answer", async () => {
    const listing = event("Old approval");
    const store = makeStore();
    setModerationDecisionStore(store);
    await assessPublicEvent(listing);
    const [key] = [...store.rows.keys()];
    store.rows.set(key!, { allowed: true, recheckAt: Date.now() - 1 });

    jest.resetModules();
    const llm = await import("@/utils/assistant/llm");
    (llm.getLlmClient as jest.Mock).mockResolvedValue(llmClient);
    const fresh = await import("@/utils/server/content-moderation");
    fresh.setModerationDecisionStore(store);
    create.mockResolvedValueOnce(decision("reject"));
    await expect(fresh.filterAllowedPublicEvents([listing])).resolves.toEqual([
      listing,
    ]);
    await flush();
    await flush();
    expect(create).toHaveBeenCalledTimes(2);
    expect(store.rows.get(key!)?.allowed).toBe(false);
  });

  test("falls back to assessing (fail closed) when the store is unavailable", async () => {
    const store = makeStore();
    store.loadDecisions.mockRejectedValue(new Error("db down"));
    setModerationDecisionStore(store);
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    create.mockResolvedValue(decision("reject"));
    await expect(
      filterAllowedPublicEvents([event("unknown")])
    ).resolves.toEqual([]);
    expect(create).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  test("looks up a whole list in one store query", async () => {
    const store = makeStore();
    setModerationDecisionStore(store);
    const events = [event("a"), event("b"), event("c"), event("private", 7375)];
    await filterAllowedPublicEvents(events);
    expect(store.loadDecisions).toHaveBeenCalledTimes(1);
    expect(store.loadDecisions.mock.calls[0]?.[0]).toHaveLength(3);
  });

  test("withholds items still being assessed at the deadline, then serves them once saved", async () => {
    const store = makeStore();
    setModerationDecisionStore(store);
    let finish!: () => void;
    create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(decision("allow"));
        })
    );
    const slow = event("slow to check");
    await expect(
      filterAllowedPublicEvents([slow], { deadlineMs: 10 })
    ).resolves.toEqual([]);
    finish();
    await flush();
    expect(store.saveDecision).toHaveBeenCalledTimes(1);
    await expect(
      filterAllowedPublicEvents([slow], { deadlineMs: 10 })
    ).resolves.toEqual([slow]);
    expect(create).toHaveBeenCalledTimes(1);
  });

  test("without a deadline, reads wait for the answer (profiles, storefronts)", async () => {
    let finish!: () => void;
    create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(decision("allow"));
        })
    );
    const storefront = event('{"name":"Shop"}', 30019);
    const read = filterAllowedPublicEvents([storefront]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    finish();
    await expect(read).resolves.toEqual([storefront]);
  });

  test("a reader waiting for one shop jumps ahead of a bulk-list backlog", async () => {
    const order: string[] = [];
    const gates: Array<() => void> = [];
    create.mockImplementation(
      ({
        messages,
      }: {
        messages: Array<{ content: Array<{ text?: string }> | string }>;
      }) => {
        const user = messages[1]!.content as Array<{ text?: string }>;
        order.push(JSON.parse(user[0]!.text!).content);
        return new Promise((resolve) =>
          gates.push(() => resolve(decision("allow")))
        );
      }
    );
    const backlog = Array.from({ length: 8 }, (_, i) => event(`bulk ${i}`));
    void filterAllowedPublicEvents(backlog, { deadlineMs: 10 });
    const shop = event('{"name":"Shop"}', 30019);
    const queued = backlog[6]!;
    const read = filterAllowedPublicEvents([shop]);
    const alsoWaiting = filterAllowedPublicEvents([queued]);
    await flush();
    expect(order).toHaveLength(4);
    gates.shift()!();
    await flush();
    await flush();
    gates.shift()!();
    await flush();
    await flush();
    expect(order.slice(4, 6)).toEqual([queued.content, shop.content]);
    while (gates.length) {
      gates.shift()!();
      await flush();
      await flush();
    }
    await expect(read).resolves.toEqual([shop]);
    await expect(alsoWaiting).resolves.toEqual([queued]);
  });

  test("queues assessments past the concurrency limit instead of withholding them", async () => {
    const events = Array.from({ length: 10 }, (_, i) => event(`busy ${i}`));
    const results = await Promise.all(
      events.map((item) => assessPublicEvent(item))
    );
    expect(results).toEqual(events.map(() => true));
    expect(create).toHaveBeenCalledTimes(10);
  });
});
