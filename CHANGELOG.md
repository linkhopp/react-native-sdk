# Changelog

## 1.1.1

- `package.json`: `repository` and `bugs` now point to
  https://github.com/linkhopp/react-native-sdk, so npm links to the source.
- README: 1.1.0 is published (the "once available" wording is gone); the
  dashboard labels are the English ones ("Connect app", "Settings"); custom
  domains (Starter plan or higher) are mentioned, with the note that opening
  the app through a custom domain has not yet been checked on a device; the
  test caveat (only mocked native modules, not on a device or emulator) now
  stands directly at the "What works" table.
- No change to the SDK code. The clipboard is cleared only after a confirmed
  match (`redeemClipboardLink()`), as before; four new tests now cover this
  (no match, missing link, HTTP error, network error).
- The repository now builds on its own: `tsconfig.json`, the vitest tests
  (`test/`), `vitest.config.mts` and a lockfile are part of it, so `npm ci`,
  `npm run typecheck`, `npm test` and `npm publish` work in a fresh clone.
  Tests and config are not part of the npm package (`files` is unchanged).

## 1.1.0

- `getInitialLink()` and `handleLink()` resolve installed-app links through
  `POST /api/v1/resolve` using the project's app key. They return the destination
  and metadata with `matchMethod: "direct"`. Startup notifications for the
  same link share a lookup and deliver at most once.
- `resolveLink(url)` resolves a LinkHopp short URL on demand. Failed lookups
  are eligible for a later retry.

- Fix: package name is `linkhopp-react-native` everywhere (README told users to install the non-existent `@linkhopp/react-native`).
- Android: Install Referrer via optional `expo-application` or `react-native-play-install-referrer`; no custom native module required. Clear warning if neither is installed.
- No device matching any more: the SDK sends only the token (no IP/OS/language/time zone/screen signals).
- iOS: the clipboard is read only by the explicit `redeemClipboardLink()` (call it from a user action). The `allowPasteboard` option is removed. The `linkhopp:` prefix is sent unchanged; the server understands it.
- Fix: each optional `require()` has its own try/catch, so Metro treats the packages as optional (verified with a real Metro 0.87.3 bundle without them installed).
- README: links open the app only after "App verbinden" in the dashboard and use `<subdomain>.linkhopp.com`.
- Fix: a network or HTTP error no longer marks the install as checked, so it is retried next launch.
- Fix: timeout detection no longer references `DOMException` (undefined in React Native).
- `@react-native-async-storage/async-storage` is now a peer dependency; clipboard, expo-application and play-install-referrer are optional peers.
- `repository` (404) removed, `homepage` is https://linkhopp.com. README states the test status.
- Tests (vitest, mocked fetch) and `typecheck` script. Honest README (what works on Android/iOS).

## 1.0.0

- Initial release.
