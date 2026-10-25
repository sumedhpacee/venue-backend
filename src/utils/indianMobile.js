export const INDIAN_MOBILE_ERROR =
  "Enter a valid Indian mobile number (10 digits starting with 6–9).";

export function normalizeIndianMobile(value) {
  const input = typeof value === "string" ? value.trim() : "";
  if (!input || !/^[+0-9 ()-]+$/.test(input)) return null;

  const compact = input.replace(/[ ()-]/g, "");
  let national = compact;
  if (compact.startsWith("+91")) {
    national = compact.slice(3);
  } else if (compact.length === 12 && compact.startsWith("91")) {
    national = compact.slice(2);
  }

  if (!/^[6-9][0-9]{9}$/.test(national)) return null;
  return `+91${national}`;
}

export function requireIndianMobile(value) {
  const normalized = normalizeIndianMobile(value);
  if (!normalized) {
    throw Object.assign(new Error(INDIAN_MOBILE_ERROR), { status: 400 });
  }
  return normalized;
}
