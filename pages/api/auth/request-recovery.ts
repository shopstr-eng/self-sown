import { NextApiRequest, NextApiResponse } from "next";
import { Client } from "pg";
import { generateRecoveryToken } from "@/utils/auth/recovery";
import { sendRecoveryEmail } from "@/utils/email/email-service";
import { recoveryRequestLimiter } from "@/utils/auth/rate-limit";
import { getSiteUrl } from "@/utils/site-url";

function getRecoveryOrigin(): string {
  const configuredUrl = process.env["NEXTAUTH_URL"] || getSiteUrl();
  let parsed: URL;
  try {
    parsed = new URL(configuredUrl);
  } catch {
    throw new Error("Invalid recovery site origin");
  }

  const isLocalHttp =
    parsed.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (
    (parsed.protocol !== "https:" && !isLocalHttp) ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("Invalid recovery site origin");
  }
  return parsed.origin;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const allowed = await recoveryRequestLimiter(req, res);
  if (!allowed) return;

  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ error: "Email is required" });
  }

  let baseUrl: string;
  try {
    // Resolve only from server configuration; request Host/forwarding headers
    // are caller-controlled and must never choose the destination in an email.
    baseUrl = getRecoveryOrigin();
  } catch (error) {
    console.error("Request recovery origin error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }

  const client = new Client({
    connectionString: process.env["DATABASE_URL"],
  });
  let transactionOpen = false;

  try {
    await client.connect();
    await client.query("BEGIN");
    transactionOpen = true;

    const recoveryRecord = await client.query(
      "SELECT pubkey FROM account_recovery WHERE email = $1",
      [email]
    );

    if (recoveryRecord.rows.length !== 1) {
      await client.query("COMMIT");
      transactionOpen = false;
      return res.status(200).json({
        success: true,
        message:
          "If an account exists with this email, a recovery link has been sent.",
      });
    }

    const { pubkey } = recoveryRecord.rows[0];
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`account-recovery-request:${pubkey}`]
    );

    await client.query(
      "DELETE FROM account_recovery_tokens WHERE expires_at < NOW() OR used = TRUE"
    );
    await client.query(
      "UPDATE account_recovery_tokens SET used = TRUE WHERE email = $1 AND used = FALSE",
      [email]
    );

    const token = generateRecoveryToken();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await client.query(
      "INSERT INTO account_recovery_tokens (email, token, expires_at) VALUES ($1, $2, $3)",
      [email, token, expiresAt]
    );

    await client.query("COMMIT");
    transactionOpen = false;

    const recoveryLink = `${baseUrl}/auth/recover?token=${token}`;

    await sendRecoveryEmail(email, recoveryLink);

    res.status(200).json({
      success: true,
      message:
        "If an account exists with this email, a recovery link has been sent.",
    });
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Request recovery rollback error:", rollbackError);
      }
    }
    console.error("Request recovery error:", error);
    res.status(500).json({ error: "Internal server error" });
  } finally {
    await client.end();
  }
}
