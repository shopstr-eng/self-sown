// Redirect URI checks for OAuth clients. Exact match against the registered
// list, with RFC 8252 loopback port flexibility. No open redirects.

const BLOCKED_SCHEMES = new Set([
  "javascript",
  "data",
  "file",
  "vbscript",
  "about",
]);

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host === "::1"
  );
}

export function parseRedirectUri(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

export function isAllowedRedirectUriShape(raw: string): boolean {
  const url = parseRedirectUri(raw);
  if (!url) return false;
  const scheme = url.protocol.replace(":", "").toLowerCase();
  if (BLOCKED_SCHEMES.has(scheme)) return false;
  if (url.username || url.password) return false;
  if (url.hash) return false;

  if (scheme === "https") return true;
  if (scheme === "http") return isLoopbackHost(url.hostname);
  // Native app / desktop clients (Claude, Cursor, VS Code) use custom schemes.
  return /^[a-z][a-z0-9+.-]*$/.test(scheme);
}

function loopbackKey(url: URL): string {
  return `${url.protocol}//${url.hostname}${url.pathname}${url.search}`;
}

export function redirectUriMatches(
  requested: string,
  registered: string[]
): boolean {
  if (!isAllowedRedirectUriShape(requested)) return false;
  const requestedUrl = parseRedirectUri(requested);
  if (!requestedUrl) return false;

  for (const candidate of registered) {
    if (candidate === requested) return true;
    const registeredUrl = parseRedirectUri(candidate);
    if (!registeredUrl) continue;
    if (
      requestedUrl.protocol === "http:" &&
      registeredUrl.protocol === "http:" &&
      isLoopbackHost(requestedUrl.hostname) &&
      isLoopbackHost(registeredUrl.hostname) &&
      requestedUrl.hostname === registeredUrl.hostname &&
      loopbackKey(requestedUrl) === loopbackKey(registeredUrl)
    ) {
      // RFC 8252 §7.3: the port on a loopback redirect may differ.
      return true;
    }
  }
  return false;
}

export function validateRedirectUriList(uris: unknown): string[] | null {
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 20) {
    return null;
  }
  const cleaned: string[] = [];
  for (const uri of uris) {
    if (typeof uri !== "string" || !isAllowedRedirectUriShape(uri)) {
      return null;
    }
    cleaned.push(uri);
  }
  return cleaned;
}
