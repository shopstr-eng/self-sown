/** @jest-environment node */
import {
  filterPublicContent,
  requirePublicContent,
  requirePublicUpload,
} from "@/utils/content-policy";

const originalFetch = global.fetch;
const fetchMock = jest.fn();
const listing = { kind: 30402, content: "farm eggs", tags: [] };
beforeEach(() => {
  global.fetch = fetchMock;
  fetchMock.mockReset();
});
afterAll(() => {
  global.fetch = originalFetch;
});

test("publication blocks on rejected, unavailable and malformed assessments", async () => {
  fetchMock.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ allowed: [false] }),
  });
  await expect(requirePublicContent(listing)).rejects.toThrow("prohibited");
  fetchMock.mockResolvedValueOnce({ ok: false });
  await expect(requirePublicContent(listing)).rejects.toThrow("prohibited");
  fetchMock.mockRejectedValueOnce(new Error("offline"));
  await expect(requirePublicContent(listing)).rejects.toThrow();
});

test("allows explicitly assessed commerce and skips private messages", async () => {
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ allowed: [true] }),
  });
  await expect(requirePublicContent(listing)).resolves.toBeUndefined();
  await expect(
    requirePublicContent({ ...listing, kind: 1059 })
  ).resolves.toBeUndefined();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("read failures hide public events without discarding private ones", async () => {
  const message = { ...listing, kind: 1059 };
  fetchMock.mockRejectedValueOnce(new Error("offline"));
  await expect(filterPublicContent([listing, message])).resolves.toEqual([
    message,
  ]);
  fetchMock.mockResolvedValueOnce({ ok: false });
  await expect(filterPublicContent([listing, message])).resolves.toEqual([
    message,
  ]);
});

test("uploads require an explicit allow before callers may contact Blossom", async () => {
  const file = new Blob(["image"], { type: "image/png" });
  fetchMock.mockResolvedValueOnce({ ok: false, json: async () => null });
  await expect(requirePublicUpload(file)).rejects.toThrow("prohibited");
  fetchMock.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ allowed: true }),
  });
  await expect(requirePublicUpload(file)).resolves.toBeUndefined();
});
