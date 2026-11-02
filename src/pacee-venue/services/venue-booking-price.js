/**
 * Canonical VenueOS booking price resolver.
 * Half-open windows [start, end). Overlaps are invalid. No ₹500 / base_price fallback.
 */

const toHm = (value) => {
  if (value == null || value === "") return "";
  const s = String(value);
  return s.length >= 5 ? s.slice(0, 5) : s;
};

const fail = (code, reason) => ({ ok: false, code, reason });

const windowBounds = (window) => ({
  startTime: toHm(window?.startTime ?? window?.start_time),
  endTime: toHm(window?.endTime ?? window?.end_time),
  price: window?.price,
});

export const pricingWindowsOverlap = (a, b) => {
  const aStart = toHm(a.startTime ?? a.start_time);
  const aEnd = toHm(a.endTime ?? a.end_time);
  const bStart = toHm(b.startTime ?? b.start_time);
  const bEnd = toHm(b.endTime ?? b.end_time);
  return Boolean(aStart && aEnd && bStart && bEnd && aStart < bEnd && bStart < aEnd);
};

export const isSamePricingWindow = (a, b) => {
  const aStart = toHm(a.startTime ?? a.start_time);
  const aEnd = toHm(a.endTime ?? a.end_time);
  const bStart = toHm(b.startTime ?? b.start_time);
  const bEnd = toHm(b.endTime ?? b.end_time);
  return Boolean(aStart && aEnd && aStart === bStart && aEnd === bEnd);
};

export const pricingWindowsConflict = (a, b) =>
  pricingWindowsOverlap(a, b) && !isSamePricingWindow(a, b);

export const findOverlappingActiveWindow = (candidate, existing = []) =>
  existing.find((window) => pricingWindowsConflict(candidate, window)) ?? null;

const setHasOverlap = (windows = []) => {
  for (let i = 0; i < windows.length; i += 1) {
    for (let j = i + 1; j < windows.length; j += 1) {
      if (pricingWindowsOverlap(windows[i], windows[j])) return true;
    }
  }
  return false;
};

const windowsContaining = (startHm, windows = []) =>
  windows.filter((window) => {
    const { startTime, endTime } = windowBounds(window);
    return Boolean(startTime && endTime && startHm >= startTime && startHm < endTime);
  });

const hasOvernightWindow = (windows = []) =>
  windows.some((window) => {
    const { startTime, endTime } = windowBounds(window);
    return Boolean(startTime && endTime && startTime >= endTime);
  });

export const hourSlots = (openTime, closeTime) => {
  const open = toHm(openTime);
  const close = toHm(closeTime);
  if (!open || !close) return [];
  const [openH, openM] = open.split(":").map(Number);
  const [closeH] = close.split(":").map(Number);
  if (![openH, openM, closeH].every(Number.isFinite)) return [];
  const firstSlotH = openM > 0 ? openH + 1 : openH;
  const lastSlotH = closeH - 1;
  const slots = [];
  for (let h = firstSlotH; h <= lastSlotH; h += 1) {
    slots.push(`${String(h).padStart(2, "0")}:00`);
  }
  return slots;
};

const durationCheckStarts = (startHm, endHm) => {
  const starts = [startHm];
  for (let h = 0; h < 24; h += 1) {
    const slot = `${String(h).padStart(2, "0")}:00`;
    if (slot > startHm && slot < endHm) starts.push(slot);
  }
  return starts;
};

export const resolveBookingPrice = ({
  startTime,
  endTime,
  pricingWindows = [],
  venueOpenTime,
  venueCloseTime,
} = {}) => {
  const start = toHm(startTime);
  const end = endTime != null && String(endTime).trim() !== "" ? toHm(endTime) : "";
  const open = toHm(venueOpenTime);
  const close = toHm(venueCloseTime);
  const windows = Array.isArray(pricingWindows) ? pricingWindows : [];

  if (end && start >= end) {
    return fail("OVERNIGHT_UNSUPPORTED", "Overnight bookings are not supported");
  }
  if (hasOvernightWindow(windows)) {
    return fail("OVERNIGHT_UNSUPPORTED", "Overnight pricing windows are not supported");
  }
  if (!open || !close || open >= close) {
    return fail("OUTSIDE_HOURS", "Start time is outside venue operating hours");
  }
  if (!start || start < open || start >= close) {
    return fail("OUTSIDE_HOURS", "Start time is outside venue operating hours");
  }
  if (end && end > close) {
    return fail("OUTSIDE_HOURS", "End time is outside venue operating hours");
  }
  if (windows.length === 0) {
    return fail("NO_WINDOWS", "No pricing windows are configured for this venue");
  }
  if (setHasOverlap(windows)) {
    return fail("OVERLAP", "Active pricing windows cannot overlap");
  }

  const starts = end ? durationCheckStarts(start, end) : [start];
  let charged = null;
  for (const check of starts) {
    const matches = windowsContaining(check, windows);
    if (matches.length > 1) {
      return fail("OVERLAP", "Active pricing windows cannot overlap");
    }
    if (matches.length === 0) {
      return fail("NO_WINDOW", "No pricing window covers the selected time");
    }
    if (!charged) charged = matches[0];
  }

  const window = windowBounds(charged);
  return {
    ok: true,
    price: Number(window.price),
    source: "window",
    window: { startTime: window.startTime, endTime: window.endTime },
  };
};

export const pricingWindowsCoverHours = (openTime, closeTime, windows = []) => {
  const slots = hourSlots(openTime, closeTime);
  if (slots.length === 0) return false;
  return slots.every(
    (startHm) =>
      resolveBookingPrice({
        startTime: startHm,
        pricingWindows: windows,
        venueOpenTime: openTime,
        venueCloseTime: closeTime,
      }).ok === true,
  );
};

export const windowsToDeleteOnRuleChange = (previous, next) => {
  if (!previous) return [];
  const prevStatus = previous.status;
  const prevStart = toHm(previous.startTime ?? previous.start_time);
  const prevEnd = toHm(previous.endTime ?? previous.end_time);
  if (prevStatus && prevStatus !== "active") return [];
  if (!prevStart || !prevEnd) return [];

  if (!next || next.status !== "active") {
    return [{ startTime: prevStart, endTime: prevEnd }];
  }

  const nextStart = toHm(next.startTime ?? next.start_time);
  const nextEnd = toHm(next.endTime ?? next.end_time);
  if (prevStart !== nextStart || prevEnd !== nextEnd) {
    return [{ startTime: prevStart, endTime: prevEnd }];
  }
  return [];
};

export const throwIfPriceRejected = (resolved) => {
  if (resolved?.ok) return resolved;
  throw Object.assign(new Error(resolved?.reason || "Unable to resolve booking price"), {
    status: 400,
    code: resolved?.code || "NO_WINDOW",
  });
};
