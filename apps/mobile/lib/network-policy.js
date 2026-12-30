// Plain CommonJS so build checks and the mobile entry point use the same rules.
const SETTINGS_HELP =
  "Open Settings → Account and replace or remove the insecure server. Its address has not been changed.";

function isLocalHost(host) {
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "[::1]" ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
  );
}

/**
 * @param {string} value
 * @param {"http" | "websocket"} [kind]
 * @param {boolean} [development]
 * @returns {void}
 */
function assertSecureServiceUrl(
  value,
  kind = "http",
  development = typeof __DEV__ !== "undefined" && __DEV__ === true
) {
  let url;
  try {
    if (/[\\\u0000-\u0020]/.test(value)) throw new Error("Ambiguous URL");
    url = new URL(value);
  } catch {
    throw new Error(`Invalid server URL. ${SETTINGS_HELP}`);
  }
  const secure = kind === "websocket" ? "wss:" : "https:";
  const localProtocol = kind === "websocket" ? "ws:" : "http:";
  if (
    !url.hostname ||
    url.username ||
    url.password ||
    (url.protocol !== secure &&
      !(
        development &&
        url.protocol === localProtocol &&
        isLocalHost(url.hostname)
      ))
  ) {
    // Never include the URL: it may contain wallet credentials or auth tokens.
    throw new Error(
      `An encrypted ${secure}// connection is required. ${SETTINGS_HELP}`
    );
  }
}

/**
 * Install before any app/SDK imports capture fetch, XHR, or WebSocket.
 * Use Expo's native fetch transport, which actually implements redirect:error.
 * RN's default XHR-backed fetch silently ignores that option.
 * @param {any} target
 * @param {boolean} development
 * @param {any} [secureFetch]
 */
function installNetworkSecurity(
  target,
  development,
  secureFetch = target.fetch
) {
  const checkRequest = (input) => {
    const value =
      typeof input === "string" ? input : (input?.url ?? String(input));
    // Local photo reads are used before uploading; these do not make requests.
    if (/^(file:|content:|data:|blob:)/i.test(value)) return;
    assertSecureServiceUrl(value, "http", development);
  };
  const originalFetch = target.fetch;
  if (originalFetch) {
    target.fetch = async (input, init) => {
      checkRequest(input);
      const value =
        typeof input === "string" ? input : (input?.url ?? String(input));
      const local = /^(file:|content:|data:|blob:)/i.test(value);
      const transport = local ? originalFetch : secureFetch;
      const response = await transport.call(target, input, {
        ...init,
        // Do not follow ANY redirect in release fetch, even if the caller asks.
        ...(!development ? { redirect: "error" } : {}),
      });
      if (response.url) checkRequest(response.url);
      return response;
    };
  }
  if (target.XMLHttpRequest) {
    const originalOpen = target.XMLHttpRequest.prototype.open;
    target.XMLHttpRequest.prototype.open = function (method, url, ...args) {
      checkRequest(url);
      return originalOpen.call(this, method, url, ...args);
    };
  }
  if (target.WebSocket) {
    const OriginalWebSocket = target.WebSocket;
    target.WebSocket = class SecureWebSocket extends OriginalWebSocket {
      constructor(url, ...args) {
        assertSecureServiceUrl(String(url), "websocket", development);
        super(url, ...args);
      }
    };
  }
}

module.exports = { assertSecureServiceUrl, installNetworkSecurity };
