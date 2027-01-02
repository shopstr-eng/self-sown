/** @jest-environment node */
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  assertSecureServiceUrl,
  installNetworkSecurity,
} from "../../apps/mobile/lib/network-policy";

describe("release service URL policy", () => {
  it.each(["https://mint.example/a", "https://media.example:8443/upload"])(
    "accepts HTTPS %s",
    (url) =>
      expect(() => assertSecureServiceUrl(url, "http", false)).not.toThrow()
  );
  it.each([
    "http://mint.example",
    "http://localhost:5000",
    "http://127.0.0.1",
    "http://10.0.2.2:5000",
    "ftp://media.example",
    "//media.example",
    "https://",
    "https://user:secret@media.example",
    "https://media.example\\@evil.test",
  ])("rejects insecure/malformed/credentialed HTTP service %s", (url) => {
    expect(() => assertSecureServiceUrl(url, "http", false)).toThrow();
  });
  it.each([
    // nosemgrep: javascript.lang.security.detect-insecure-websocket.detect-insecure-websocket -- This occurrence is a test assertion, stored fixture, or comment about rejecting ws://.
    "ws://relay.example",
    "ws://localhost:8080",
    "https://relay.example",
    "wss://",
  ])("rejects invalid release relay %s", (url) =>
    expect(() => assertSecureServiceUrl(url, "websocket", false)).toThrow()
  );
  it("accepts secure custom relay ports and paths", () => {
    expect(() =>
      assertSecureServiceUrl("wss://relay.example:8443/a", "websocket", false)
    ).not.toThrow();
  });
  it.each([
    "http://localhost:5000",
    "http://127.0.0.1:5000",
    "http://10.0.2.2:5000",
    "http://192.168.1.5:5000",
  ])("permits explicit local development %s only in development", (url) => {
    expect(() => assertSecureServiceUrl(url, "http", true)).not.toThrow();
    expect(() => assertSecureServiceUrl(url, "http", false)).toThrow();
  });
  it("does not permit arbitrary remote HTTP even in development", () => {
    expect(() =>
      assertSecureServiceUrl("http://mint.example", "http", true)
    ).toThrow();
    expect(() =>
      assertSecureServiceUrl("ws://localhost.evil.test", "websocket", true)
    ).toThrow();
    expect(() =>
      assertSecureServiceUrl("ws://localhost:8080", "websocket", true)
    ).not.toThrow();
  });
  it("does not echo secrets in errors or rewrite an insecure URL", () => {
    const url = "http://user:password@server.example?secret=wallet-secret";
    try {
      assertSecureServiceUrl(url, "http", false);
      throw new Error("Expected rejection");
    } catch (error) {
      expect((error as Error).message).toContain("Settings");
      expect((error as Error).message).not.toMatch(
        /password|wallet-secret|server\.example/
      );
    }
    expect(url).toMatch(/^http:/);
  });
});

function transports(development = false) {
  const originalFetch = jest.fn(async (..._args: unknown[]) => ({ url: "" }));
  const secureFetch = jest.fn(async (..._args: unknown[]) => ({ url: "" }));
  const open = jest.fn();
  const connect = jest.fn();
  class Xhr {
    open = open;
  }
  // The native XHR API defines open on the prototype.
  Xhr.prototype.open = open;
  class Socket {
    static OPEN = 1;
    constructor(...args: unknown[]) {
      connect(...args);
    }
  }
  const target = {
    fetch: originalFetch,
    XMLHttpRequest: Xhr,
    WebSocket: Socket,
  };
  installNetworkSecurity(target, development, secureFetch);
  return { target, originalFetch, secureFetch, open, connect };
}

describe("installed connection boundaries", () => {
  it("routes release HTTP through the redirect-aware transport before SDKs capture fetch", async () => {
    const { target, secureFetch, originalFetch } = transports();
    await target.fetch("https://api.example", {
      method: "POST",
      redirect: "follow",
      body: "private",
    });
    expect(secureFetch).toHaveBeenCalledWith(
      "https://api.example",
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        body: "private",
      })
    );
    expect(originalFetch).not.toHaveBeenCalled();
  });
  it("blocks stored or imported cleartext request URLs before any network call", async () => {
    const { target, secureFetch, originalFetch } = transports();
    await expect(target.fetch("http://old-mint.example/keys")).rejects.toThrow(
      /encrypted/
    );
    await expect(
      target.fetch({ url: "http://old-media.example/upload" })
    ).rejects.toThrow(/Settings/);
    expect(secureFetch).not.toHaveBeenCalled();
    expect(originalFetch).not.toHaveBeenCalled();
  });
  it("propagates a redirect rejection without retrying or leaking the body to another URL", async () => {
    const { target, secureFetch } = transports();
    secureFetch.mockRejectedValueOnce(new Error("Redirect not allowed"));
    await expect(
      target.fetch("https://mint.example", { body: "private" })
    ).rejects.toThrow(/Redirect/);
    expect(secureFetch).toHaveBeenCalledTimes(1);
  });
  it("also rejects an unexpected cleartext final response URL", async () => {
    const { target, secureFetch } = transports();
    secureFetch.mockResolvedValueOnce({ url: "http://mint.example" });
    await expect(target.fetch("https://mint.example")).rejects.toThrow(
      /encrypted/
    );
  });
  it("allows local asset reads without giving remote requests an exemption", async () => {
    const { target, secureFetch, originalFetch } = transports();
    await target.fetch("file:///photo.jpg");
    await target.fetch("content://media/photo");
    expect(originalFetch).toHaveBeenCalledTimes(2);
    expect(secureFetch).not.toHaveBeenCalled();
  });
  it("blocks direct XHR before open", () => {
    const { target, open } = transports();
    // Bypass the test constructor's instance property to exercise native prototype semantics.
    expect(() =>
      target.XMLHttpRequest.prototype.open("POST", "http://media.example")
    ).toThrow(/encrypted/);
    expect(open).not.toHaveBeenCalled();
    target.XMLHttpRequest.prototype.open("GET", "https://media.example");
    expect(open).toHaveBeenCalledTimes(1);
  });
  it("blocks WebSockets before construction while preserving constants and arguments", () => {
    const { target, connect } = transports();
    // nosemgrep: javascript.lang.security.detect-insecure-websocket.detect-insecure-websocket -- This occurrence is a test assertion, stored fixture, or comment about rejecting ws://.
    expect(() => new target.WebSocket("ws://relay.example")).toThrow(
      /encrypted/
    );
    expect(connect).not.toHaveBeenCalled();
    new target.WebSocket("wss://relay.example", ["nostr"]);
    expect(connect).toHaveBeenCalledWith("wss://relay.example", ["nostr"]);
    expect(target.WebSocket.OPEN).toBe(1);
  });
  it("preserves explicitly local development fetch and socket access", async () => {
    const { target, secureFetch, connect } = transports(true);
    await target.fetch("http://10.0.2.2:5000/api/test");
    new target.WebSocket("ws://localhost:8081");
    expect(secureFetch).toHaveBeenCalledWith(
      "http://10.0.2.2:5000/api/test",
      {}
    );
    expect(connect).toHaveBeenCalledTimes(1);
  });
});

it("installs the guard with Expo's redirect-aware fetch before router/SDK imports", () => {
  const entry = readFileSync(
    path.join(process.cwd(), "apps/mobile/index.js"),
    "utf8"
  );
  expect(entry.indexOf('require("expo")')).toBeLessThan(
    entry.indexOf("installNetworkSecurity")
  );
  expect(entry.indexOf("installNetworkSecurity")).toBeLessThan(
    entry.indexOf('require("expo-router/entry")')
  );
  expect(entry).toContain('require("expo/fetch").fetch');
  expect(entry).toContain("__DEV__ === true");
});
