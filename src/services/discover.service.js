import { sql } from "../config/db.js";

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const getDiscoverPlayers = async (userId, limit = 10) => {
  const [caller] = await sql`
    SELECT latitude, longitude FROM profiles WHERE user_id = ${userId}::uuid
  `;

  const rows = await sql`
    SELECT
      u.id,
      p.first_name,
      p.last_name,
      p.age,
      p.city,
      p.latitude,
      p.longitude,
      p.bio,
      p.skill_level,
      p.reliability_score,
      p.respect_score,
      p.matches_played,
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
    LIMIT ${limit}
  `;

  const callerLat = caller?.latitude;
  const callerLon = caller?.longitude;

  return rows.map((r) => ({
    id: r.id,
    displayName: [r.first_name, r.last_name].filter(Boolean).join(" "),
    firstName: r.first_name,
    age: r.age,
    city: r.city,
    distance:
      callerLat && callerLon && r.latitude && r.longitude
        ? Math.round(haversineKm(callerLat, callerLon, r.latitude, r.longitude) * 10) / 10
        : null,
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
  return { matched: true, connectionId: existing.id };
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
