# linkhopp-react-native

Deferred deep links for React Native and Expo. Token-based, no device
fingerprinting, flat price per app, contract with a German company.
Pure TypeScript, no native code of its own.

LinkHopp is a service for business customers. Prices are on
<https://linkhopp.com/pricing>. Documentation:
<https://linkhopp.com/docs/react-native>.

These instructions describe version **1.1.0**. Use the registry commands below.

## What works, honestly

Each LinkHopp project gets its own link address: `https://<subdomain>.linkhopp.com/<code>`.
Links open your app (instead of the browser) **only after** you have entered
your app data (iOS Team ID and Bundle ID, Android package and SHA-256
fingerprint) in the dashboard under **Connect app** (German dashboard: *App verbinden*) and set your project
address there. Until then the address publishes no app association files and
links open in the browser.

Projects on the Starter plan or higher can also connect a custom domain of
their own (in the dashboard under **Settings**: 1 domain on Starter, 3 on Pro,
10 on Business). The verification files are then served on that domain as
well, and your app has to know that domain too. **Opening the app through a
custom domain has not yet been checked on a device.**

**This package has so far only been tested with mocked native modules, not on
a device or emulator** (see "Test status"). The table below describes what the
code is built to do, not what has been verified on a device.

| | Android | iOS |
| --- | --- | --- |
| Link opens the installed app | yes, after "Connect app" + intent filter for `<subdomain>.linkhopp.com` | yes, after "Connect app" + Associated Domain `applinks:<subdomain>.linkhopp.com` |
| Deferred link after install | yes: Play Install Referrer token (needs `expo-application` or `react-native-play-install-referrer`) | only from a user action: `redeemClipboardLink()` reads a `linkhopp:<token>` clipboard value |
| Anything else | no device matching: without a token there is no match | same |

The SDK sends the original short URL for installed-app links and the token
for deferred links. It sends no device signals. iOS has no install referrer. The clipboard
is read **only** when your app calls `redeemClipboardLink()`, for example
from a button the user taps. iOS 16+ shows a paste prompt; ask for consent first
(Section 25 TDDDG in Germany).

## Install

### Expo (managed or prebuild)

```bash
npx expo install linkhopp-react-native@1.1.0 @react-native-async-storage/async-storage expo-application
# optional, only for the iOS clipboard path:
npx expo install @react-native-clipboard/clipboard
```

Android needs `expo-application` for the deferred link. The Install Referrer is
a native API, so it does **not** work in Expo Go: use a development build
(`npx expo run:android` or EAS Build).

Add App Links / Universal Links in `app.json`, using your project address
`<subdomain>.linkhopp.com` (shown in the dashboard):

```json
{ "expo": {
  "ios": { "associatedDomains": ["applinks:<subdomain>.linkhopp.com"] },
  "android": { "intentFilters": [{
    "action": "VIEW", "autoVerify": true,
    "data": [{ "scheme": "https", "host": "<subdomain>.linkhopp.com" }],
    "category": ["BROWSABLE", "DEFAULT"] }] }
} }
```

### Bare React Native

```bash
npm install linkhopp-react-native@1.1.0 @react-native-async-storage/async-storage
npm install react-native-play-install-referrer      # Android deferred link
# optional, iOS clipboard path:
npm install @react-native-clipboard/clipboard
cd ios && pod install
```

`react-native-play-install-referrer` (MIT, RN >= 0.68) is a plain React Native
library and works without Expo. Alternatively install `expo-application` via
`npx install-expo-modules`. The three optional packages are loaded defensively,
so the Metro bundle builds even if they are not installed. If the referrer
package is missing, the SDK logs one warning and returns no deferred link.

Then add the intent filter to `AndroidManifest.xml` and the Associated Domains
entitlement in Xcode for `<subdomain>.linkhopp.com`.

## Quick Start

### 1. Initialize the SDK

Call `init()` once at app startup, before any other LinkHopp method. Set
`apiKey` to the project's app key from the dashboard. Keep the management key
on your server.

```ts
import { LinkHopp } from 'linkhopp-react-native';

LinkHopp.init({ apiKey: 'YOUR_APP_KEY' });
```

To use a custom backend URL:

```ts
LinkHopp.init({
  apiKey: 'YOUR_APP_KEY',
  baseUrl: 'https://custom.example.com',
});
```

### 2. Check for Deferred Deep Links

After a fresh install on Android, call `checkDeferredLink()` to detect whether the
user arrived via a LinkHopp link. This runs at most once per installation. On iOS
it returns `null`; see "iOS: clipboard token" below.

```ts
const link = await LinkHopp.checkDeferredLink();

if (link) {
  console.log('Deferred link found:', link.destinationUrl);
  console.log('Campaign:', link.campaign);
  console.log('Match method:', link.matchMethod);
  // Navigate the user to the intended screen
}
```

### 3. Handle Incoming Links (Warm Start)

Register a listener to receive the resolved link when the app is already running:

```ts
LinkHopp.handleLink((link) => {
  console.log('Incoming link:', link.destinationUrl);
  // Navigate to the target screen
});
```

### 4. Get the Initial Link (Cold Start)

Resolve the link that opened the app:

```ts
const initialLink = await LinkHopp.getInitialLink();

if (initialLink) {
  console.log('App opened via:', initialLink.destinationUrl);
}
```

### 5. Full Example

```tsx
import React, { useEffect } from 'react';
import { LinkHopp } from 'linkhopp-react-native';

function App() {
  useEffect(() => {
    LinkHopp.init({ apiKey: 'YOUR_APP_KEY' });
    let active = true;
    let receivedDirectLink = false;

    const openDirectLink = (link: { destinationUrl: string }) => {
      if (!active) return;
      receivedDirectLink = true;
      navigateTo(link.destinationUrl);
    };

    LinkHopp.handleLink(openDirectLink);
    void (async () => {
      const initialLink = await LinkHopp.getInitialLink();
      if (initialLink) openDirectLink(initialLink);
      if (!active || receivedDirectLink) return;

      const deferred = await LinkHopp.checkDeferredLink();
      if (active && !receivedDirectLink && deferred) {
        navigateTo(deferred.destinationUrl);
      }
    })();

    return () => {
      active = false;
      LinkHopp.dispose();
    };
  }, []);

  return <YourApp />;
}
```

### 6. Cleanup

Call `dispose()` when the root component unmounts to remove link listeners:

```ts
LinkHopp.dispose();
```

## LinkHoppLink Type

Every resolved link has the following shape:

| Field            | Type                      | Description                              |
| ---------------- | ------------------------- | ---------------------------------------- |
| `destinationUrl` | `string`                  | The target URL / deep link               |
| `metadata`       | `Record<string, unknown>` | Free-form metadata from the dashboard    |
| `campaign`       | `string \| null`          | Campaign name                            |
| `utmSource`      | `string \| null`          | UTM source parameter                     |
| `utmMedium`      | `string \| null`          | UTM medium parameter                     |
| `utmCampaign`    | `string \| null`          | UTM campaign parameter                   |
| `matchMethod`    | `string \| null`          | How the match was established            |

## Android: Install Referrer

No custom native module is needed any more. Install `expo-application` or
`react-native-play-install-referrer` (see Install). Order tried:
`expo-application`, `react-native-play-install-referrer`, and (legacy) a
self-written `NativeModules.LinkHoppInstallReferrer`.

## Test status

- The package was built with unit tests for direct resolution, duplicate
  startup notifications, failure recovery, Play Install Referrer and clipboard
  matching. This repository holds the files of the published 1.1.0 package;
  the test setup is added here with version 1.1.1.
- Device verification for this React Native package is pending. The older
  deferred flow was exercised with the Flutter SDK on 15 Nov 2026 on a Play
  Store emulator and an iPhone.

## iOS: clipboard token (optional)

Call this only from an explicit user action (button tap), after consent:

```ts
const link = await LinkHopp.redeemClipboardLink(); // reads "linkhopp:<token>", clears it on match
```

The SDK reads the clipboard when the app calls `redeemClipboardLink()`.

## What it does not do

- No device fingerprinting: without a token there is no match.
- No install referrer on iOS; the iOS deferred path works only through the
  clipboard after a user action.
- No deferred link in Expo Go (the Install Referrer is a native API).

## Behaviour notes

- `checkDeferredLink()` runs once per installation. A network error or HTTP
  error does not count; it is retried on the next launch.
- `handleLink()` and `getInitialLink()` resolve the original HTTPS LinkHopp URL
  with your app key. The result contains the destination, metadata, campaign
  and UTM fields with `matchMethod: "direct"`.
- The cold-start getter and startup stream event share an in-flight lookup.
  The SDK delivers the start link once and suppresses repeat notifications
  for the same URL within two seconds of delivery. Later user taps on a warm
  app can deliver the same link again.
- A missing, disabled or password-protected link, a rejected key, or a network
  or server error yields `null` from the getter. The listener runs only on
  success. Direct resolution logs a diagnostic without the URL, key or server
  error body.
- Call `await LinkHopp.resolveLink(originalUrl)` to resolve a known LinkHopp
  short URL on demand or retry after a failure. It returns the result to the
  caller and does not trigger the listener.

## Development

The test setup (tests, `tsconfig.json`, lockfile) is added to this repository
with version 1.1.1. From then on:

```bash
npm ci && npm run typecheck && npm test
```

## License

MIT
