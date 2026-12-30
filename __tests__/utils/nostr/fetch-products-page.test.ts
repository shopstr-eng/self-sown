import { fetchProductsPage } from "@/utils/nostr/fetch-products-page";

const payload = (events: unknown[], nextOffset = "none") => ({
  ok: true,
  headers: {
    get: (name: string) => (name === "X-Next-Offset" ? nextOffset : null),
  },
  json: async () => events,
});

afterEach(() => jest.restoreAllMocks());

test("shares one request between concurrent loads of the same page", async () => {
  let release!: (value: unknown) => void;
  global.fetch = jest.fn(
    () =>
      new Promise((resolve) => {
        release = resolve as (value: unknown) => void;
      })
  ) as unknown as typeof fetch;
  const first = fetchProductsPage(0, 500);
  const second = fetchProductsPage(0, 500);
  release(payload([{ id: "a" }]));
  await expect(first).resolves.toEqual({
    events: [{ id: "a" }],
    nextOffset: null,
  });
  await expect(second).resolves.toEqual({
    events: [{ id: "a" }],
    nextOffset: null,
  });
  expect(global.fetch).toHaveBeenCalledTimes(1);

  // Once settled, a later load asks the server again.
  global.fetch = jest
    .fn()
    .mockResolvedValue(payload([], "500")) as typeof fetch;
  await expect(fetchProductsPage(0, 500)).resolves.toEqual({
    events: [],
    nextOffset: 500,
  });
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test("an abort stops only that caller from waiting", async () => {
  let release!: (value: unknown) => void;
  global.fetch = jest.fn(
    () =>
      new Promise((resolve) => {
        release = resolve as (value: unknown) => void;
      })
  ) as unknown as typeof fetch;
  const controller = new AbortController();
  const aborted = fetchProductsPage(0, 500, controller.signal);
  const other = fetchProductsPage(0, 500);
  controller.abort();
  await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
  release(payload([{ id: "b" }]));
  await expect(other).resolves.toEqual({
    events: [{ id: "b" }],
    nextOffset: null,
  });
});

test("returns null for a failed response", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: false }) as typeof fetch;
  await expect(fetchProductsPage(0, 500)).resolves.toBeNull();
});
