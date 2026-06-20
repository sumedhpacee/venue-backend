import { sql } from "../config/db.js";

export const getDiscoverPlayers = async (userId, limit = 30) => {
  const [caller] = await sql`
    SELECT latitude, longitude FROM profiles WHERE user_id = ${userId}::uuid
  `;
  // Pass through as nullable floats so the SQL distance is computed only when
  // BOTH the caller and the candidate have coordinates.
  const callerLat = caller?.latitude ?? null;
  const callerLon = caller?.longitude ?? null;

  // Discover is ranked by the two signals that matter for finding someone to play
  // with: LOCATION and SPORTS.
  //   1. distance_km (haversine, computed in SQL) — nearest first; coordinate-less
  //      users sink to the bottom (NULLS LAST) instead of being randomly mixed in.
  //   2. shared_sports — among players at a similar/unknown distance, those who play
  //      the same sports as the caller rank higher.
  //   3. recency — fresh signups rank above stale seed rows on a full tie.
  // Without an ORDER BY, a small LIMIT against a large user table almost never
  // returns the people actually near you, so the feed felt broken.
  const rows = await sql`
    WITH caller_sports AS (
      SELECT sport_id FROM user_sports WHERE user_id = ${userId}::uuid
    )
    SELECT
      u.id,
      p.first_name,
      p.last_name,
      p.age,
      p.city,
      p.bio,
      p.skill_level,
      p.reliability_score,
      p.respect_score,
      p.matches_played,
      CASE
        WHEN ${callerLat}::float8 IS NOT NULL
         AND ${callerLon}::float8 IS NOT NULL
         AND p.latitude IS NOT NULL
         AND p.longitude IS NOT NULL
        THEN 6371 * 2 * asin(sqrt(
          power(sin(radians(p.latitude - ${callerLat}::float8) / 2), 2) +
          cos(radians(${callerLat}::float8)) * cos(radians(p.latitude)) *
          power(sin(radians(p.longitude - ${callerLon}::float8) / 2), 2)
        ))
        ELSE NULL
      END AS distance_km,
      COUNT(DISTINCT us.sport_id) FILTER (
        WHERE us.sport_id IN (SELECT sport_id FROM caller_sports)
      ) AS shared_sports,
      COALESCE(
        json_agg(s.name ORDER BY s.name) FILTER (WHERE s.name IS NOT NULL),
        '[]'
      ) AS sports
    FROM users u
    JOIN profiles p ON p.user_id = u.id
    LEFT JOIN user_sports us ON us.user_id = u.id
    LEFT JOIN sports s ON s.id = us.sport_id
    WHERE u.id != ${userId}::uuid
      AND u.id NOT IN (
        SELECT swipee_id FROM player_swipes WHERE swiper_id = ${userId}::uuid
      )
      AND p.first_name IS NOT NULL
    GROUP BY u.id, p.first_name, p.last_name, p.age, p.city, p.latitude, p.longitude,
             p.bio, p.skill_level, p.reliability_score, p.respect_score, p.matches_played
    HAVING COUNT(s.id) > 0
    ORDER BY distance_km ASC NULLS LAST, shared_sports DESC, u.created_at DESC
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    id: r.id,
    displayName: [r.first_name, r.last_name].filter(Boolean).join(" "),
    firstName: r.first_name,
    age: r.age,
    city: r.city,
    distance: r.distance_km != null ? Math.round(r.distance_km * 10) / 10 : null,
    sharedSports: Number(r.shared_sports) || 0,
    sports: r.sports,
    bio: r.bio || "",
    reliabilityScore: r.reliability_score ?? 0,
    respectScore: r.respect_score ?? 0,
    matchesPlayed: r.matches_played ?? 0,
    skillLevel: r.skill_level || "",
  }));
};

export const recordSwipe = async (swiperId, swipeeId, direction) => {
  await sql`
    INSERT INTO player_swipes (swiper_id, swipee_id, direction)
    VALUES (${swiperId}::uuid, ${swipeeId}::uuid, ${direction})
    ON CONFLICT (swiper_id, swipee_id) DO UPDATE SET direction = ${direction}
  `;

  if (direction === "pass") return { matched: false, connectionId: null };

  const [reverse] = await sql`
    SELECT 1 FROM player_swipes
    WHERE swiper_id = ${swipeeId}::uuid
      AND swipee_id = ${swiperId}::uuid
      AND direction IN ('like', 'superlike')
  `;

  if (!reverse) return { matched: false, connectionId: null };

  // Sort IDs to satisfy UNIQUE (user1_id, user2_id) constraint
  const [u1, u2] = [swiperId, swipeeId].sort();

  // INSERT ... ON CONFLICT DO NOTHING avoids a UNIQUE violation when two mutual
  // likes land simultaneously. If the row already exists, RETURNING yields nothing
  // and we fall through to the SELECT to retrieve the existing id.
  const [inserted] = await sql`
    INSERT INTO player_connections (user1_id, user2_id, initiator_id)
    VALUES (${u1}::uuid, ${u2}::uuid, ${swiperId}::uuid)
    ON CONFLICT (user1_id, user2_id) DO NOTHING
    RETURNING id
  `;
  if (inserted) return { matched: true, connectionId: inserted.id };

  const [existing] = await sql`
    SELECT id FROM player_connections WHERE user1_id = ${u1}::uuid AND user2_id = ${u2}::uuid
  `;
  // `existing` is essentially always present here (we just saw the conflict), but
  // guard against a concurrent delete so we never throw on `.id`.
  return { matched: true, connectionId: existing?.id ?? null };
};

/**
 * Undo a swipe: remove the swipe row so the player returns to the caller's feed,
 * and drop any connection that swipe had formed (the match is no longer mutual).
 * Idempotent — deleting a non-existent swipe/connection is a no-op.
 */
export const removeSwipe = async (swiperId, swipeeId) => {
  await sql`
    DELETE FROM player_swipes
    WHERE swiper_id = ${swiperId}::uuid AND swipee_id = ${swipeeId}::uuid
  `;
  const [u1, u2] = [swiperId, swipeeId].sort();
  await sql`
    DELETE FROM player_connections
    WHERE user1_id = ${u1}::uuid AND user2_id = ${u2}::uuid
  `;
  return { removed: true };
};

export const getUserConnections = async (userId) => {
  const rows = await sql`
    SELECT
      c.id            AS connection_id,
      c.created_at    AS connected_at,
      u.id            AS partner_id,
      p.first_name,
      p.last_name,
      p.city,
      p.reliability_score,
      p.respect_score,
      p.matches_played,
      COALESCE(
        json_agg(s.name ORDER BY s.name) FILTER (WHERE s.name IS NOT NULL),
        '[]'
      ) AS sports
    FROM player_connections c
    JOIN users u ON u.id = CASE
      WHEN c.user1_id = ${userId}::uuid THEN c.user2_id
      ELSE c.user1_id
    END
    JOIN profiles p ON p.user_id = u.id
    LEFT JOIN user_sports us ON us.user_id = u.id
    LEFT JOIN sports s ON s.id = us.sport_id
    WHERE c.user1_id = ${userId}::uuid OR c.user2_id = ${userId}::uuid
    GROUP BY c.id, c.created_at, u.id, p.first_name, p.last_name, p.city,
             p.reliability_score, p.respect_score, p.matches_played
    ORDER BY c.created_at DESC
  `;

  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  const now = Date.now();

  return rows.map((r) => ({
    connectionId: r.connection_id,
    connectedAt: r.connected_at,
    isNew: now - new Date(r.connected_at).getTime() < ONE_DAY_MS,
    partner: {
      id: r.partner_id,
      displayName: [r.first_name, r.last_name].filter(Boolean).join(" "),
      city: r.city,
      sports: r.sports,
      reliabilityScore: r.reliability_score ?? 0,
      respectScore: r.respect_score ?? 0,
      matchesPlayed: r.matches_played ?? 0,
    },
  }));
};
