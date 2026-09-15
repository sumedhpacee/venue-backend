/**
 * Maps a raw users+profiles row (and the user's sports) into a public-safe
 * profile object. Explicit allowlist — never spread the row, so private fields
 * (email, phone, firebase_uid) can never leak.
 *
 * `contextSportSkill` (Phase P11.2 — Play Call) is the caller's OWN opt-in
 * addition: pass `{ sportName, skillLevel }` when the response is being
 * shown in the context of one specific sport (e.g. a Play Call for
 * "Badminton") to surface that sport's skill rating — never the user's
 * full profile_sport_skills list, which stays private. Omit for the
 * generic profile view (unchanged from before this phase).
 */
export const toPublicProfile = (row, sportsRows = [], contextSportSkill = null) => {
  if (!row) return null;

  const displayName =
    [row.first_name, row.last_name].filter(Boolean).join(" ").trim() ||
    row.display_name ||
    "Player";

  return {
    id: row.user_id,
    displayName,
    photoURL: row.photo_url ?? null,
    age: row.age ?? null,
    city: row.city || "",
    bio: row.bio || "",
    skillLevel: row.skill_level || "",
    // Derived boolean only — never the raw email/phone that back it.
    verified: !!(row.email_verified || row.phone_verified),
    reliabilityScore: row.reliability_score ?? 0,
    respectScore: row.respect_score ?? 0,
    matchesPlayed: row.matches_played ?? 0,
    sports: sportsRows.map((s) => s.name),
    // Only present when the caller supplied sport context (see above).
    contextSportSkill: contextSportSkill
      ? { sportName: contextSportSkill.sportName, skillLevel: contextSportSkill.skillLevel }
      : null,
  };
};
