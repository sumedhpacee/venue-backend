// Sport-specific minimum match duration (PACEE product policy). Keyed by the
// canonical sport name in the `sports` table / constants/data.js on mobile —
// "Box Cricket" is a format of Cricket, not a separate sport in this app, so
// it's covered by the "Cricket" entry rather than a duplicate row. Pickleball
// isn't currently a selectable sport in the app (not in sports table or the
// mobile SPORTS list) — kept here so the rule is already correct the day it
// is added, but it can never match today.
// Sports with no entry here (Tennis, Swimming, Volleyball) have no minimum
// enforced — the product policy only specifies these six.
export const SPORT_MIN_MATCH_DURATION_MINUTES = {
  Badminton: 40,
  "Table Tennis": 40,
  Pickleball: 40,
  Football: 60,
  Cricket: 60,
  Basketball: 60,
};

/**
 * Parse a Postgres TIME value ("HH:MM" or "HH:MM:SS") into minutes since
 * midnight. Returns null for anything malformed.
 */
export const parseTimeToMinutes = (t) => {
  if (typeof t !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t.trim());
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
};

/**
 * Validates a match's start/end time against sport-specific minimum
 * durations. Duration is always derived from the timestamps themselves
 * (never trusts a client-supplied duration field).
 *
 * Intentionally a no-op when either time is absent — matches.start_time is
 * required at the DB level but end_time is nullable (open-ended / flexible-
 * time matches are an existing, legitimate feature); there's no duration to
 * validate without both ends.
 *
 * Throws Error with one of: INVALID_TIME_FORMAT, END_NOT_AFTER_START,
 * DURATION_TOO_SHORT (carries .sportName and .minDuration for the caller to
 * build a specific message).
 */
export const validateMatchDuration = (sportName, startTime, endTime) => {
  if (!startTime || !endTime) return;

  const startMins = parseTimeToMinutes(startTime);
  const endMins = parseTimeToMinutes(endTime);
  if (startMins === null || endMins === null) {
    throw new Error("INVALID_TIME_FORMAT");
  }

  const durationMinutes = endMins - startMins;
  if (durationMinutes <= 0) {
    // TIME columns carry no date component, so an "overnight" match (end <
    // start) isn't representable in the current schema — treat it the same
    // as any other non-positive duration rather than inventing wraparound
    // semantics the app doesn't otherwise support.
    throw new Error("END_NOT_AFTER_START");
  }

  const minDuration = SPORT_MIN_MATCH_DURATION_MINUTES[sportName];
  if (minDuration && durationMinutes < minDuration) {
    const err = new Error("DURATION_TOO_SHORT");
    err.sportName = sportName;
    err.minDuration = minDuration;
    throw err;
  }
};
