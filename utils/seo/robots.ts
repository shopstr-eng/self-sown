const NOINDEX_PATHS = new Set(["/delete-account", "/orders", "/wallet"]);

export function getRobotsDirective(pathname: string): string | null {
  return NOINDEX_PATHS.has(pathname) ? "noindex, follow" : null;
}
