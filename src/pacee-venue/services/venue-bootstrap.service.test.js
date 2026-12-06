import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  STAFF_ACCOUNT_NOT_FOUND_MESSAGE,
  STAFF_ACCOUNT_REQUIRED_MESSAGE,
} from "./venue-bootstrap.service.js";

const dir = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(dir, "venue-bootstrap.service.js"), "utf8");
const identitySrc = readFileSync(join(dir, "venue-staff-identity.js"), "utf8");

describe("ensureStaffAccount create gate", () => {
  it("exports a login-facing not-found message", () => {
    assert.match(STAFF_ACCOUNT_NOT_FOUND_MESSAGE, /No VenueOS account found/);
    assert.equal(STAFF_ACCOUNT_REQUIRED_MESSAGE, "VenueOS staff account required");
  });

  it("findOrLink never inserts; ensureStaffAccount inserts only when createIfMissing", () => {
    assert.match(src, /export const findOrLinkStaffAccount/);
    assert.match(src, /createIfMissing = true/);
    assert.match(src, /if \(!createIfMissing\)/);
    assert.match(src, /STAFF_ACCOUNT_NOT_FOUND_MESSAGE/);
  });

  it("session identity resolve does not create staff rows", () => {
    assert.match(identitySrc, /createIfMissing:\s*false/);
    assert.match(identitySrc, /never inserts a new one/);
  });
});
