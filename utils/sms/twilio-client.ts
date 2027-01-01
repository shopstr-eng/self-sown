// Twilio access: direct credentials first, then the Replit connection.
// Never log the credentials.

interface TwilioCredentials {
  accountSid: string;
  apiKey: string;
  apiKeySecret: string;
  fromNumber: string;
}

function directCredentials(): TwilioCredentials | null {
  const accountSid = (process.env.TWILIO_ACCOUNT_SID || "").trim();
  const fromNumber = (
    process.env.TWILIO_FROM ||
    process.env.TWILIO_PHONE_NUMBER ||
    ""
  ).trim();
  const apiKey = (process.env.TWILIO_API_KEY || "").trim();
  const apiKeySecret = (
    process.env.TWILIO_API_KEY_SECRET ||
    process.env.TWILIO_API_SECRET ||
    ""
  ).trim();
  const authToken = (process.env.TWILIO_AUTH_TOKEN || "").trim();

  if (!accountSid || !fromNumber) return null;
  if (apiKey && apiKeySecret) {
    return { accountSid, apiKey, apiKeySecret, fromNumber };
  }
  if (authToken) {
    return {
      accountSid,
      apiKey: accountSid,
      apiKeySecret: authToken,
      fromNumber,
    };
  }
  return null;
}

async function getReplitCredentials(): Promise<TwilioCredentials> {
  const token = process.env.REPL_IDENTITY
    ? "repl " + process.env.REPL_IDENTITY
    : process.env.WEB_REPL_RENEWAL
      ? "depl " + process.env.WEB_REPL_RENEWAL
      : null;
  if (!token) throw new Error("X_REPLIT_TOKEN not found for repl/depl");

  const response = await fetch(
    `https://${process.env.REPLIT_CONNECTORS_HOSTNAME}/api/v2/connection?include_secrets=true&connector_names=twilio`,
    { headers: { Accept: "application/json", "X-Replit-Token": token } }
  );
  const settings = (await response.json()).items?.[0]?.settings;
  if (
    !settings?.account_sid ||
    !settings.api_key ||
    !settings.api_key_secret ||
    !settings.phone_number
  ) {
    throw new Error("Twilio not connected");
  }
  return {
    accountSid: settings.account_sid,
    apiKey: settings.api_key,
    apiKeySecret: settings.api_key_secret,
    fromNumber: settings.phone_number,
  };
}

async function getCredentials(): Promise<TwilioCredentials> {
  const direct = directCredentials();
  if (direct) return direct;
  return getReplitCredentials();
}

export type TwilioSendResult =
  | { ok: true; sid: string }
  | { ok: false; errorCode: number };

export async function sendTwilioSms(
  to: string,
  body: string
): Promise<TwilioSendResult> {
  const { accountSid, apiKey, apiKeySecret, fromNumber } =
    await getCredentials();
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${apiKey}:${apiKeySecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        To: to,
        From: fromNumber,
        Body: body,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    }
  );
  const data = await response.json().catch(() => ({}));
  return response.ok
    ? { ok: true, sid: String(data.sid) }
    : { ok: false, errorCode: Number(data.code) || response.status };
}
