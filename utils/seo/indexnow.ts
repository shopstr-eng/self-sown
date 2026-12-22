export function indexNowKey() {
  const value = process.env.INDEXNOW_KEY;
  return value && /^[A-Za-z0-9-]{8,128}$/.test(value) ? value : null;
}
