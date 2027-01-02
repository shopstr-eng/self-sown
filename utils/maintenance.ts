function flagOn(value: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes(
    (value || "").trim().toLowerCase()
  );
}

export function maintenanceModeEnabled(): boolean {
  return flagOn(process.env.MAINTENANCE_MODE);
}

export function readOnlyModeEnabled(): boolean {
  return flagOn(process.env.APP_READ_ONLY);
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function maintenanceBlock(
  method: string,
  pathname: string
): { status: number; body: string } | null {
  if (pathname === "/api/health") return null;
  if (maintenanceModeEnabled()) {
    return {
      status: 503,
      body: "Self-sown is briefly unavailable for maintenance.",
    };
  }
  if (readOnlyModeEnabled() && !SAFE_METHODS.has(method.toUpperCase())) {
    return {
      status: 503,
      body: "Self-sown is read-only during a database move.",
    };
  }
  return null;
}
