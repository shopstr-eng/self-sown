export const CONSENT_BANNER_HEIGHT_VAR = "--ss-consent-banner-height";
export const LISTING_BUY_BAR_HEIGHT_VAR = "--ss-listing-buy-bar-height";
export const BOTTOM_INSET_EVENT = "ss-bottom-inset-change";

export function setRootCssPx(name: string, value: number) {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty(
    name,
    `${Math.max(0, Math.round(value))}px`
  );
  window.dispatchEvent(new Event(BOTTOM_INSET_EVENT));
}

export function clearRootCssVar(name: string) {
  if (typeof document === "undefined") return;
  document.documentElement.style.removeProperty(name);
  window.dispatchEvent(new Event(BOTTOM_INSET_EVENT));
}

export function readBottomInsetPx(): number {
  if (typeof document === "undefined") return 0;
  const styles = getComputedStyle(document.documentElement);
  const consent =
    parseFloat(styles.getPropertyValue(CONSENT_BANNER_HEIGHT_VAR)) || 0;
  const buyBar =
    parseFloat(styles.getPropertyValue(LISTING_BUY_BAR_HEIGHT_VAR)) || 0;
  return consent + buyBar;
}
