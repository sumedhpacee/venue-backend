/**
 * Read-only VenueOS integrity inventory.
 *
 * Prints identifiers and aggregate counts only. It never prints credentials,
 * emails, invite tokens, bank payloads, or other personal/sensitive values.
 */
import "dotenv/config";
import {
  describeDatabaseIdentity,
  resolveVenueDatabaseUrl,
} from "../src/config/venue-db-safety.js";

const url = resolveVenueDatabaseUrl(process.env);
const identity = describeDatabaseIdentity(url);
const { venueDb } = await import("../src/config/db-venue.js");

const [summary, inviteIntegrity, bankStorage, organisationCoverage, venueCoverage] =
  await Promise.all([
    venueDb`
      SELECT
        (SELECT COUNT(*)::int FROM organisations) AS organisations,
        (SELECT COUNT(*)::int FROM venues WHERE deleted_at IS NULL) AS active_venues,
        (SELECT COUNT(*)::int FROM staff_accounts) AS staff_accounts,
        (SELECT COUNT(*)::int FROM staff_assignments) AS staff_assignments,
        (SELECT COUNT(*)::int FROM staff_invites) AS staff_invites;
    `,
    venueDb`
      SELECT
        COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
        COUNT(*) FILTER (WHERE status = 'pending' AND token_hash IS NULL)::int
          AS pending_without_token_hash,
        COUNT(*) FILTER (WHERE email_status = 'failed')::int AS email_failed
      FROM staff_invites;
    `,
    venueDb`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (
          WHERE account_number_encrypted ~ '^\\s*\\{'
            AND account_number_encrypted LIKE '%"v":1%'
            AND account_number_encrypted LIKE '%"alg":"aes-256-gcm"%'
        )::int AS encrypted_v1,
        COUNT(*) FILTER (
          WHERE account_number_encrypted ~ '^\\s*\\{'
            AND NOT (
              account_number_encrypted LIKE '%"v":1%'
              AND account_number_encrypted LIKE '%"alg":"aes-256-gcm"%'
            )
        )::int AS encrypted_legacy_format,
        COUNT(*) FILTER (WHERE account_number_encrypted ~ '^[0-9\\s-]+$')::int
          AS legacy_plaintext,
        COUNT(*) FILTER (WHERE account_number_encrypted IS NULL)::int AS missing
      FROM venue_bank_accounts;
    `,
    venueDb`
      SELECT
        o.id::text AS organisation_id,
        COUNT(DISTINCT sa.venue_id) FILTER (WHERE sa.venue_id IS NOT NULL)::int AS venues,
        COUNT(*) FILTER (
          WHERE sa.active = true
            AND (sa.ends_at IS NULL OR sa.ends_at > NOW())
            AND LOWER(r.name) IN ('owner', 'organisation owner')
        )::int AS active_owners
      FROM organisations o
      LEFT JOIN staff_assignments sa ON sa.organisation_id = o.id
      LEFT JOIN roles r ON r.id = sa.role_id
      GROUP BY o.id
      ORDER BY o.id;
    `,
    venueDb`
      SELECT
        v.id::text AS venue_id,
        (SELECT COUNT(*)::int FROM venue_sports vs WHERE vs.venue_id = v.id) AS sports,
        (SELECT COUNT(*)::int FROM facilities f WHERE f.venue_id = v.id) AS facilities,
        (SELECT COUNT(*)::int FROM staff_assignments sa
          WHERE sa.venue_id = v.id AND sa.active = true
            AND (sa.ends_at IS NULL OR sa.ends_at > NOW())) AS active_staff,
        (SELECT COUNT(*)::int FROM venue_hours vh WHERE vh.venue_id = v.id) AS hours,
        (SELECT COUNT(*)::int FROM venue_policies vp WHERE vp.venue_id = v.id) AS policies,
        (SELECT COUNT(*)::int FROM venue_bank_accounts ba WHERE ba.venue_id = v.id)
          AS bank_accounts
      FROM venues v
      WHERE v.deleted_at IS NULL
      ORDER BY v.id;
    `,
  ]);

const report = {
  generatedAt: new Date().toISOString(),
  database: identity,
  summary: summary[0],
  inviteIntegrity: inviteIntegrity[0],
  bankStorage: bankStorage[0],
  organisationsWithoutActiveOwner: organisationCoverage
    .filter((row) => row.active_owners === 0)
    .map((row) => ({ organisationId: row.organisation_id, venues: row.venues })),
  venuesWithoutActiveStaff: venueCoverage
    .filter((row) => row.active_staff === 0)
    .map((row) => row.venue_id),
  venuesWithFacilitiesButNoSportMapping: venueCoverage
    .filter((row) => row.facilities > 0 && row.sports === 0)
    .map((row) => row.venue_id),
  incompleteVenueSetup: venueCoverage
    .filter((row) => row.hours === 0 || row.policies === 0 || row.bank_accounts === 0)
    .map((row) => ({
      venueId: row.venue_id,
      hours: row.hours,
      policies: row.policies,
      bankAccounts: row.bank_accounts,
    })),
};

console.log(JSON.stringify(report, null, 2));
