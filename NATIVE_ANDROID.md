# Mullaji Gym Android test build

The Android app bundles the approved member UI and retained club workspace. Native HTTP connects only to the existing `https://mullajigym.pages.dev` API. There is no remote WebView `server.url`, development API address, database credential, new backend or data migration in the build.

- Package: `com.mullajigym.member`; version: `0.6.1-live`, code 7; Android 7/API 24 minimum.
- Run with Node 22, JDK 21, the Android SDK and pnpm 10.18.0. Android Studio is unnecessary.
- `pnpm install --frozen-lockfile`, `pnpm native:sync`, then run `gradlew :app:assembleDebug :app:testDebugUnitTest :app:lintDebug :app:assembleDebugAndroidTest` inside `android/` (`gradlew.bat` on Windows).
- The output is `android/app/build/outputs/apk/debug/app-debug.apk`. This is a sideloaded debug test build; keep the existing app installed when updating it.
- First sign in with an existing live member account. Complete the profile, enable secure quick sign-in, then test the device's biometric prompt after signing out. Native credentials store a rotating opaque device token behind biometric-protected Android Keystore access, not the member password. The server revokes device access on password change/archive.
- Existing HTTPS attendance tags use the Android app-link/NDEF filters. `member-client/public/.well-known/assetlinks.json` associates the domain with the current test signing certificate; its SHA-256 must match the installed APK. Use a separate reviewed certificate association for a future release-signed app. Legacy `mullajimember://attendance/tap/...` links are also recognized.
- Tag opening does not mark attendance: the member must confirm the server-selected check-in/check-out action. Native links reject foreign hosts and malformed/retired links.
- Home → Your reminders enables the local schedule and offers test water/protein alerts after approximately 1/2 minutes. The user-provided tone is packaged as `res/raw/club_reminder.wav`. Normal reminders are inexact and may run in Doze without requesting exact-alarm access. Android battery/notification settings can delay or suppress them. Up to 60 reminders covering at most seven days are renewed on app use/resume; this is not a perpetual server-push scheduler.
- App data/credential backup and cleartext network traffic are disabled. Native API requests share the app's HTTPS cookie jar; Chrome/browser sessions remain independent.

Run `pnpm exec vitest run qa/native-*.test.ts` for native transport, link-validation, biometric cancellation/rotation and notification scheduling/cancellation tests. These use fictional bridges, not fingerprint hardware. Physical NFC, fingerprint and notification delivery must be verified on the phone. Never run fixture/reset scripts against production.
