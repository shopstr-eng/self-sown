import { getPublicBaseUrl, getInternalBaseUrl } from "@/utils/deployment-url";
import { getClientIp } from "@/utils/client-ip";
import { authorizeFlowJob, isVercelCronRequest } from "@/utils/cron-auth";
import { inProcessSchedulersEnabled } from "@/utils/schedulers-enabled";
import { isPlatformHost } from "@/utils/platform-hosts";
import { recordsFromVercel } from "@/utils/vercel/domains";
import { sendGridConfigured } from "@/utils/email/sendgrid-client";
import { customDomainCnameTarget } from "@/utils/custom-domain-config";
import { maintenanceBlock } from "@/utils/maintenance";

const ORIGINAL = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe("deployment URL fallbacks", () => {
  it("prefers NEXT_PUBLIC_BASE_URL, then Replit, then Vercel", () => {
    delete process.env.NEXT_PUBLIC_BASE_URL;
    delete process.env.REPLIT_DEV_DOMAIN;
    process.env.VERCEL_URL = "self-sown-git-preview.vercel.app";
    expect(getPublicBaseUrl()).toBe("https://self-sown-git-preview.vercel.app");
  });

  it("keeps localhost self-calls off Vercel", () => {
    delete process.env.VERCEL;
    process.env.PORT = "5000";
    expect(getInternalBaseUrl()).toBe("http://localhost:5000");
  });

  it("uses the public origin for self-calls on Vercel", () => {
    process.env.VERCEL = "1";
    process.env.NEXT_PUBLIC_BASE_URL = "https://self-sown.com";
    expect(getInternalBaseUrl()).toBe("https://self-sown.com");
  });
});

describe("client IP", () => {
  it("prefers x-vercel-forwarded-for on Vercel", () => {
    process.env.VERCEL = "1";
    const req = {
      headers: {
        "x-vercel-forwarded-for": "203.0.113.9",
        "x-forwarded-for": "1.1.1.1, 8.8.8.8",
      },
      socket: { remoteAddress: "10.0.0.1" },
    } as any;
    expect(getClientIp(req)).toBe("203.0.113.9");
  });

  it("keeps Replit rightmost forwarded IP when proxy headers are trusted", () => {
    delete process.env.VERCEL;
    process.env.TRUST_PROXY_HEADERS = "true";
    const req = {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
      socket: { remoteAddress: "9.9.9.9" },
    } as any;
    expect(getClientIp(req)).toBe("5.6.7.8");
  });
});

describe("cron auth and schedulers", () => {
  it("accepts Vercel cron bearer on GET", () => {
    process.env.CRON_SECRET = "cron-secret-value";
    const req = {
      method: "GET",
      headers: { authorization: "Bearer cron-secret-value" },
    } as any;
    expect(isVercelCronRequest(req)).toBe(true);
    expect(authorizeFlowJob(req)).toBe(true);
  });

  it("leaves in-process schedulers on unless Vercel or the flag disables them", () => {
    delete process.env.VERCEL;
    delete process.env.ENABLE_IN_PROCESS_SCHEDULERS;
    expect(inProcessSchedulersEnabled()).toBe(true);
    process.env.VERCEL = "1";
    expect(inProcessSchedulersEnabled()).toBe(false);
  });
});

describe("platform hosts and domain defaults", () => {
  it("treats vercel.app as a platform host", () => {
    expect(isPlatformHost("self-sown.vercel.app")).toBe(true);
    expect(isPlatformHost("shop.example.com")).toBe(false);
  });

  it("keeps the Replit CNAME default until an override is set", () => {
    delete process.env.CUSTOM_DOMAIN_CNAME_TARGET;
    delete process.env.REPLIT_DEPLOYMENT_HOST;
    expect(customDomainCnameTarget()).toBe("milk-market.replit.app");
  });
});

describe("direct credentials", () => {
  it("treats SendGrid as configured from SENDGRID_API_KEY", () => {
    delete process.env.REPLIT_CONNECTORS_HOSTNAME;
    process.env.SENDGRID_API_KEY = "sg-test";
    process.env.SENDGRID_FROM_EMAIL = "hello@example.com";
    expect(sendGridConfigured()).toBe(true);
  });
});

describe("maintenance flags", () => {
  it("blocks writes in read-only mode and leaves health open", () => {
    process.env.APP_READ_ONLY = "true";
    delete process.env.MAINTENANCE_MODE;
    expect(maintenanceBlock("POST", "/api/cart")).toEqual({
      status: 503,
      body: "Self-sown is read-only during a database move.",
    });
    expect(maintenanceBlock("GET", "/api/health")).toBeNull();
    expect(maintenanceBlock("GET", "/")).toBeNull();
  });
});

describe("Vercel DNS records", () => {
  it("shows apex A records and verification TXT from the API payload", () => {
    const records = recordsFromVercel(
      "farm.example",
      {
        verification: [
          {
            type: "TXT",
            domain: "_vercel.farm.example",
            value: "vc-domain-verify=abc",
          },
        ],
      },
      {
        recommendedIPv4: [{ rank: 1, value: ["76.76.21.21"] }],
        recommendedCNAME: [{ rank: 1, value: "cname.vercel-dns.com" }],
      }
    );
    expect(records.some((record) => record.type === "A")).toBe(true);
    expect(
      records.some((record) => record.value === "vc-domain-verify=abc")
    ).toBe(true);
  });
});
