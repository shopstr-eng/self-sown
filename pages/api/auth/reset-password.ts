import { NextApiRequest, NextApiResponse } from "next";
import { Client } from "pg";
import {
  hashRecoveryKey,
  decryptNsecWithRecoveryKey,
  encryptNsecWithRecoveryKey,
} from "@/utils/auth/recovery";
import { hashPassword, encryptEmailNsec } from "@/utils/auth/credential-crypto";
import { recoveryResetLimiter } from "@/utils/auth/rate-limit";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const allowed = await recoveryResetLimiter(req, res);
  if (!allowed) return;

  const { token, recoveryKey, newPassword } = req.body;

  if (!token || !recoveryKey || !newPassword) {
    return res
      .status(400)
      .json({ error: "Token, recovery key, and new password are required" });
  }

  res.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, private"
  );
  res.setHeader("Pragma", "no-cache");

  const client = new Client({
    connectionString: process.env["DATABASE_URL"],
  });

  try {
    await client.connect();
    await client.query("BEGIN");

    const tokenResult = await client.query(
      "SELECT email, expires_at, used FROM account_recovery_tokens WHERE token = $1 FOR UPDATE",
      [token]
    );

    if (tokenResult.rows.length === 0) {
      return res.status(400).json({ error: "Invalid recovery token" });
    }

    const { email, expires_at, used } = tokenResult.rows[0];

    if (used) {
      return res
        .status(400)
        .json({ error: "This recovery token has already been used" });
    }

    if (new Date(expires_at) <= new Date()) {
      return res.status(400).json({ error: "This recovery token has expired" });
    }

    const recoveryRecord = await client.query(
      "SELECT pubkey, recovery_key_hash, recovery_encrypted_nsec, auth_type FROM account_recovery WHERE email = $1 FOR UPDATE",
      [email]
    );

    if (recoveryRecord.rows.length !== 1) {
      return res
        .status(400)
        .json({ error: "No recovery information found for this email" });
    }

    const { pubkey, recovery_key_hash, recovery_encrypted_nsec, auth_type } =
      recoveryRecord.rows[0];

    const providedHash = hashRecoveryKey(recoveryKey);
    if (providedHash !== recovery_key_hash) {
      return res.status(400).json({ error: "Invalid recovery key" });
    }

    let nsec: string;
    try {
      nsec = decryptNsecWithRecoveryKey(recovery_encrypted_nsec, recoveryKey);
    } catch {
      return res.status(400).json({
        error: "Failed to decrypt account data. Invalid recovery key.",
      });
    }

    if (auth_type === "email") {
      // v2 credential storage; throws (→ 500) if AUTH_ENCRYPTION_KEY is
      // unset rather than persisting a weak row.
      const updated = await client.query(
        "UPDATE email_auth SET password_hash = $1, encrypted_nsec = $2 WHERE email = $3 AND pubkey = $4",
        [
          hashPassword(email, newPassword),
          encryptEmailNsec(nsec, email, newPassword),
          email,
          pubkey,
        ]
      );
      if (updated.rowCount !== 1) {
        throw new Error("Recovery identity does not match email credentials");
      }
    }

    const newRecoveryEncryptedNsec = encryptNsecWithRecoveryKey(
      nsec,
      recoveryKey
    );
    await client.query(
      "UPDATE account_recovery SET recovery_encrypted_nsec = $1, updated_at = CURRENT_TIMESTAMP WHERE pubkey = $2",
      [newRecoveryEncryptedNsec, pubkey]
    );

    await client.query(
      "UPDATE account_recovery_tokens SET used = TRUE WHERE token = $1",
      [token]
    );
    await client.query("COMMIT");

    res.status(200).json({
      success: true,
      nsec,
      pubkey,
      authType: auth_type,
    });
  } catch (error) {
    console.error("Reset password error:", error);
    res.status(500).json({ error: "Internal server error" });
  } finally {
    // Also rolls back early validation returns; a committed transaction is
    // unaffected. Never leave a token consumed after a failed credential write.
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
  }
}
