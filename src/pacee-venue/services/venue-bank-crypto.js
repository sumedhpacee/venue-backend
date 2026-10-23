import crypto from "node:crypto";

const encryptionKey = (env) => {
  const secret = env.VENUE_BANK_ENCRYPTION_KEY;
  if (!secret) {
    throw Object.assign(new Error("VENUE_BANK_ENCRYPTION_KEY is required"), { status: 503 });
  }
  if (String(secret).length < 32) {
    throw Object.assign(new Error("VENUE_BANK_ENCRYPTION_KEY must be at least 32 characters"), {
      status: 503,
    });
  }
  return crypto.createHash("sha256").update(String(secret)).digest();
};

const BANK_ENVELOPE_AAD = Buffer.from("venue-bank:v1", "utf8");

export const encryptBankAccountNumber = (accountNumber, env = process.env) => {
  const plain = String(accountNumber ?? "").replace(/\s/g, "");
  if (!plain) {
    throw Object.assign(new Error("accountNumber is required"), { status: 400 });
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(env), iv);
  cipher.setAAD(BANK_ENVELOPE_AAD);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return JSON.stringify({
    v: 1,
    alg: "aes-256-gcm",
    last4: plain.slice(-4),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  });
};

export const decryptBankAccountNumber = (stored, env = process.env) => {
  let payload;
  try {
    payload = JSON.parse(stored);
    if (payload?.v !== 1 || payload?.alg !== "aes-256-gcm") throw new Error("invalid envelope");

    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      encryptionKey(env),
      Buffer.from(payload.iv, "base64"),
    );
    decipher.setAAD(BANK_ENVELOPE_AAD);
    decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(payload.data, "base64")),
      decipher.final(),
    ]).toString("utf8");

    if (plain.slice(-4) !== payload.last4) throw new Error("invalid envelope metadata");
    return plain;
  } catch (error) {
    if (error?.status === 503) throw error;
    throw Object.assign(new Error("Stored bank account could not be decrypted"), { status: 500 });
  }
};

export const describeStoredBankAccount = (stored) => {
  if (!stored) return { state: "missing", last4: null };
  try {
    const payload = JSON.parse(stored);
    const last4IsSafe = typeof payload?.last4 === "string" && /^\d{4}$/.test(payload.last4);
    const ivIsValid =
      typeof payload?.iv === "string" && Buffer.from(payload.iv, "base64").length === 12;
    const tagIsValid =
      typeof payload?.tag === "string" && Buffer.from(payload.tag, "base64").length === 16;
    const dataIsValid =
      typeof payload?.data === "string" && Buffer.from(payload.data, "base64").length > 0;
    const valid =
      payload?.v === 1 &&
      payload?.alg === "aes-256-gcm" &&
      last4IsSafe &&
      ivIsValid &&
      tagIsValid &&
      dataIsValid;
    if (valid) return { state: "encrypted", last4: payload.last4 };
    const legacyEncrypted = last4IsSafe && ivIsValid && tagIsValid && dataIsValid;
    if (legacyEncrypted) {
      return { state: "encrypted_legacy_format", last4: payload.last4 };
    }
  } catch {
    // Classify legacy numeric values below; never return the stored value.
  }
  if (/^[0-9\s-]+$/.test(String(stored))) {
    return { state: "legacy_plaintext", last4: null };
  }
  return { state: "invalid", last4: null };
};

export const maskBankAccountRow = (row) => {
  const account = describeStoredBankAccount(row.account_number_encrypted);
  return {
    id: row.id,
    venueId: row.venue_id,
    accountName: row.account_name,
    accountNumberLast4: account.last4,
    accountNumberState: account.state,
    ifsc: row.ifsc,
    bankName: row.bank_name,
    verificationStatus: row.verification_status,
    isPrimary: Boolean(row.is_primary),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

// Backward-compatible name for existing callers and tests.
export const serializeBankAccountRow = maskBankAccountRow;
