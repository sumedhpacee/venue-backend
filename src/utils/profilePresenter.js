/**
 * Maps a raw users+profiles row (and the user's sports) into a public-safe
 * profile object. Explicit allowlist — never spread the row, so private fields
 * (email, phone, firebase_uid) can never leak.
 */
export const toPublicProfile = (row, sportsRows = []) => {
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
    reliabilityScore: row.reliability_score ?? 0,
    respectScore: row.respect_score ?? 0,
    matchesPlayed: row.matches_played ?? 0,
    sports: sportsRows.map((s) => s.name),
  };
};
