/**
 * Converts a rupee amount (as stored in bookings.price / payments.amount,
 * NUMERIC(10,2) — which the Postgres driver returns as a string) to integer
 * paise for the Razorpay API, which only accepts amounts as integers in the
 * smallest currency unit. This is the single point of unit conversion —
 * never multiply by 100 inline elsewhere.
 */
export const rupeesToPaise = (amountInRupees) => {
  const rupees = Number(amountInRupees);
  if (!Number.isFinite(rupees) || rupees < 0) {
    throw new Error("Invalid amount");
  }
  return Math.round(rupees * 100);
};
