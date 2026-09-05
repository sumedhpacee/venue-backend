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
2. ~~`PACEE-mobile/app/profile/wallet-deposits.jsx` — showed entirely mocked refund/deposit numbers disconnected from any backend data.~~ **Fixed 2026-09-05:** the screen now shows a genuine "coming soon" empty state with no mock numbers, venues, or transactions. `PACEE-mobile/app/(tabs)/profile.jsx`'s "Wallet and deposits" row already just links there with a "Soon" badge — it never rendered fake data itself. The underlying gap (no refund/wallet system on the backend) is still open; this only closes the false-promise-surface part of it.

### Pre-existing ESLint `import/no-unresolved` false positives on other native modules

- **Status:** Open
- **Added:** 2026-09-03

`PACEE-mobile/.eslintrc.js` has a scoped override for `react-native-razorpay` (ships without a `main`/`exports` field ESLint's static resolver understands — Metro resolves it fine at build/runtime, this is lint-only). A full project lint sweep found the same false-positive class pre-exists, unscoped, on other native-module imports: `expo-image-picker` (`app/(tabs)/profile.jsx`, `components/admin/VenueForm.jsx`), `expo-location` (`hooks/useCurrentLocation.js`), `socket.io-client` (`services/chat.service.js`), and `@react-native-community/datetimepicker` (`app/create-match.jsx`). Next time someone touches one of those files, expect the same pre-commit hook failure — same fix pattern applies (a scoped `overrides` entry), not fixed here since none of them blocked this session's work.

### PACEE-mobile has no automated test suite

- **Status:** Open
- **Added:** 2026-09-05

`jest`, `jest-expo`, and `@testing-library/react-native` are all installed as devDependencies, and `package.json`'s `test` script is `jest`, but there is no Jest configuration anywhere (no `"jest"` key in `package.json`, no `jest.config.js`) and zero `*.test.js`/`*.test.jsx` files exist in the repo. Running `npm test` (or `npx jest`) as-is does not exit — it hangs rather than cleanly reporting "no tests found," since there's no config telling Jest how to transform React Native/Expo source. This is pre-existing, not a regression — no mobile tests existed before either. All mobile-side verification so far has been done through real, running-app testing plus one-off throwaway Jest runs with an explicit `--preset=jest-expo` flag, never a checked-in suite.
