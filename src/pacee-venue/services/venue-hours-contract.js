/**
 * Canonical weekly-hours contract for PUT { days } / GET { hours }.
 * dayOfWeek: Sunday=0 … Saturday=6. Flag: closed (isOpen is ignored).
 */

const normalizeTime = (value) => {
  if (value == null || value === "") return null;
  const s = String(value).trim();
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (!m) {
    throw Object.assign(new Error(`Invalid time: ${value}`), { status: 400 });
  }
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) {
    throw Object.assign(new Error(`Invalid time: ${value}`), { status: 400 });
  }
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
};

const timeToMinutes = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

const formatTimeForJson = (t) => {
  if (t == null) return null;
  const s = String(t);
  return s.length >= 5 ? s.slice(0, 5) : s;
};

export const formatHour = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  dayOfWeek: r.day_of_week,
  openTime: formatTimeForJson(r.open_time),
  closeTime: formatTimeForJson(r.close_time),
  closed: Boolean(r.closed),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const parseHoursPutBody = ({ days } = {}) => {
  if (!Array.isArray(days) || days.length === 0) {
    throw Object.assign(new Error("days array is required"), { status: 400 });
  }

  return days.map((day) => {
    const dayOfWeek = Number(day.dayOfWeek);
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      throw Object.assign(new Error("dayOfWeek must be an integer 0–6"), { status: 400 });
    }

    const closed = Boolean(day.closed);
    let openTime;
    let closeTime;

    if (closed) {
      openTime = day.openTime != null ? normalizeTime(day.openTime) : null;
      closeTime = day.closeTime != null ? normalizeTime(day.closeTime) : null;
    } else {
      if (day.openTime == null || day.closeTime == null) {
        throw Object.assign(
          new Error(`openTime and closeTime are required when day ${dayOfWeek} is not closed`),
          { status: 400 },
        );
      }
      openTime = normalizeTime(day.openTime);
      closeTime = normalizeTime(day.closeTime);
      if (timeToMinutes(openTime) >= timeToMinutes(closeTime)) {
        throw Object.assign(new Error(`openTime must be before closeTime for day ${dayOfWeek}`), {
          status: 400,
        });
      }
    }

    return { dayOfWeek, closed, openTime, closeTime };
  });
};
