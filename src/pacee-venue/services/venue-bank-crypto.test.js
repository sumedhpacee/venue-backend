import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  decryptBankAccountNumber,
  describeStoredBankAccount,
  encryptBankAccountNumber,
  serializeBankAccountRow,
} from "./venue-bank-crypto.js";

const key = "test-only-bank-encryption-key-with-32-characters";
const secureEnv = { VENUE_BANK_ENCRYPTION_KEY: key };

describe("bank account encryption", () => {
  it("requires a dedicated encryption key and never falls back to database configuration", () => {
    assert.throws(
      () =>
        encryptBankAccountNumber("123456789012", {
          NEW_VENUE_DB_URL: "postgresql://user:secret@example.invalid/db",
        }),
      /VENUE_BANK_ENCRYPTION_KEY is required/,
    );
    assert.throws(
      () => encryptBankAccountNumber("123456789012", { VENUE_BANK_ENCRYPTION_KEY: "short" }),
      /at least 32 characters/,
    );
  });

  it("stores an authenticated ciphertext envelope with a random IV", () => {
    const first = encryptBankAccountNumber("1234 5678 9012", {
      VENUE_BANK_ENCRYPTION_KEY: key,
    });
    const second = encryptBankAccountNumber("1234 5678 9012", {
      VENUE_BANK_ENCRYPTION_KEY: key,
    });
    const a = JSON.parse(first);
    const b = JSON.parse(second);

    assert.deepEqual(Object.keys(a).sort(), ["alg", "data", "iv", "last4", "tag", "v"]);
    assert.equal(a.v, 1);
    assert.equal(a.alg, "aes-256-gcm");
    assert.equal(a.last4, "9012");
    assert.equal(first.includes("123456789012"), false);
    assert.notEqual(a.iv, b.iv);
    assert.notEqual(a.data, b.data);
  });

  it("decrypts an authenticated envelope and rejects tampering", () => {
    const encrypted = encryptBankAccountNumber("123456789012", secureEnv);
    assert.equal(decryptBankAccountNumber(encrypted, secureEnv), "123456789012");

    const payload = JSON.parse(encrypted);
    payload.data = Buffer.from("tampered").toString("base64");
    assert.throws(() => decryptBankAccountNumber(JSON.stringify(payload), secureEnv));
  });

  it("classifies encrypted, legacy plaintext, and invalid stored values without returning raw data", () => {
    const encrypted = encryptBankAccountNumber("123456789012", {
      VENUE_BANK_ENCRYPTION_KEY: key,
    });
    assert.deepEqual(describeStoredBankAccount(encrypted), {
      state: "encrypted",
      last4: "9012",
    });
    assert.deepEqual(describeStoredBankAccount("123456789012"), {
      state: "legacy_plaintext",
      last4: null,
    });
    assert.deepEqual(
      describeStoredBankAccount(
        JSON.stringify({
          last4: "9012",
          iv: Buffer.alloc(12, 1).toString("base64"),
          tag: Buffer.alloc(16, 2).toString("base64"),
          data: Buffer.from("ciphertext").toString("base64"),
        }),
      ),
      { state: "encrypted_legacy_format", last4: "9012" },
    );
    assert.deepEqual(describeStoredBankAccount("not-an-account-payload"), {
      state: "invalid",
      last4: null,
    });
  });

  it("serializes bank rows without ciphertext or legacy plaintext", () => {
    const row = {
      id: "bank-1",
      venue_id: 22,
      account_name: "Venue Account",
      account_number_encrypted: "123456789012",
      ifsc: "TEST0001234",
      bank_name: "Test Bank",
      verification_status: "pending",
      is_primary: true,
      created_at: "2026-10-23T00:00:00.000Z",
      updated_at: "2026-10-23T00:00:00.000Z",
    };
    const output = serializeBankAccountRow(row);
    assert.deepEqual(output, {
      id: "bank-1",
      venueId: 22,
      accountName: "Venue Account",
      accountNumberLast4: null,
      accountNumberState: "legacy_plaintext",
      ifsc: "TEST0001234",
      bankName: "Test Bank",
      verificationStatus: "pending",
      isPrimary: true,
      createdAt: "2026-10-23T00:00:00.000Z",
      updatedAt: "2026-10-23T00:00:00.000Z",
    });
    assert.equal(JSON.stringify(output).includes("123456789012"), false);
    assert.equal("account_number_encrypted" in output, false);
  });

  it("never returns unsafe last4 metadata from a malformed envelope", () => {
    const malicious = JSON.stringify({
      v: 1,
      alg: "aes-256-gcm",
      last4: "123456789012",
      iv: Buffer.alloc(12).toString("base64"),
      tag: Buffer.alloc(16).toString("base64"),
      data: Buffer.from("ciphertext").toString("base64"),
    });
    const output = serializeBankAccountRow({
      id: "bank-bad",
      account_number_encrypted: malicious,
    });

    assert.equal(output.accountNumberState, "invalid");
    assert.equal(output.accountNumberLast4, null);
    assert.doesNotMatch(JSON.stringify(output), /123456789012/);
  });
});
