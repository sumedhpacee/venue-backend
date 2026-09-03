# Backlog

Tracked gaps that were deliberately deferred rather than fixed in place. Each entry should stay here until it's actually resolved — closing one means removing it, not letting it go stale.

Note: this is a plain markdown file because no real issue tracker exists yet. When one is adopted (Linear/Jira/GitHub Issues), migrate these entries into it rather than maintaining both.

## Open

### No real refund/wallet system exists on the backend

- **Status:** Open
- **Added:** 2026-09-03

`payment_status` has no `refunded` state, and no Razorpay refund API is called anywhere in the backend.

Known false-promise surfaces:

1. `PACEE-mobile/app/profile/my-bookings.jsx` — the cancel-confirmation dialog now shows accurate copy based on `paymentStatus`, but cancelling a paid booking still doesn't process a real refund.
2. `PACEE-mobile/app/profile/wallet-deposits.jsx` / `PACEE-mobile/app/(tabs)/profile.jsx` — show entirely mocked refund/deposit numbers disconnected from any backend data.
