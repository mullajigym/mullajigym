# One front-desk NFC attendance tag

Use **one writable NFC tag** at the front desk, containing one ordinary HTTPS attendance link. The app does not use in-browser NFC APIs or program the tag. Existing front-desk name/phone check-in and checkout remain available.

## One-tag settings

Sign in as administrator and open **Settings → NFC attendance tag**. Enter the eventual app's HTTPS origin, for example `https://gym.example.com` (replace this example with the actual domain). Select **Create attendance link** or **Save tag domain**, then copy the single **Attendance HTTPS link**.

The link has the form `https://your-app-domain/attendance/tap/<key>`. It contains no member ID, chosen action, credentials or timestamp. The old separate Check In and Check Out URLs are retired; use the one attendance link shown in Settings.

**Rotate attendance link** replaces the current link and invalidates unfinished confirmations using its old key. Copy the replacement and rewrite the same physical tag. Saving a changed domain keeps the key but also requires rewriting the tag. No app deployment happens when editing these settings.

## Write the tag when the HTTPS domain is ready

1. Make the app and `/api` available on the same HTTPS origin with a valid certificate and correct host/scheme forwarding. Use the actual domain, not localhost, a laptop IP or a tunnel.
2. Copy **Attendance HTTPS link** from Settings.
3. In an NFC writer, choose an **NDEF URL/URI record**. Write the complete link as the first and preferably only record on a writable tag with sufficient capacity. Read it back and compare it with Settings.
4. Label the one front-desk tag **Attendance — Check In / Check Out**. Keep it writable so its link can be replaced after rotation.

No physical tag has been written or programmed by this implementation.

## Member confirmation

Scanning or opening the link **never records attendance automatically**. If needed, the member signs in on the same attendance page. A signed-in active member then sees a mobile-friendly **Confirm attendance** popup with both actions:

| Current server state | Check In                     | Check Out                        |
| -------------------- | ---------------------------- | -------------------------------- |
| No open visit        | Highlighted and enabled      | Disabled: no open visit to close |
| Open visit exists    | Disabled: already checked in | Highlighted and enabled          |

The member must explicitly tap the enabled action. Canceling or closing the popup makes no attendance change. If attendance changed elsewhere after the popup opened, the server rejects the stale confirmation. It does **not** silently turn Check In into Check Out or vice versa. **Review attendance again** fetches a new snapshot and requires another explicit choice.

The server selects the member from the authenticated session, checks active/unarchived membership, and records its own timestamp. Confirmations are account-bound, expiring and tied to the tag key and captured visit state. Repeated confirmation of the same action returns its original result; concurrent confirmations cannot create two open visits or close a later visit. After checkout, the member can return later and start another visit using the same tag.

Times are displayed in IST. Checkout shows the saved check-in/check-out times and actual duration: 8:55 pm to 9:55 pm is **1 hour**. The same tag is used when entering and leaving. Staff accounts use the existing manual attendance desk.

## Presence limitation and pending phone taps

A static URL can be copied, bookmarked or shared and opened away from the gym. Sign-in and confirmation identify the requester; they do **not** prove physical presence. Rotation revokes an old URL but is not a location check. The manual front-desk workflow remains the fallback.

Actual iPhone/Android NFC taps, tag writing/read-back and the eventual HTTPS host are **pending**. Focused local NFC checks use fictional data; they cannot validate phone radio hardware, OS URL notifications or real NFC-to-browser handoff.

NDEF URL behavior is described by [Apple](https://developer.apple.com/documentation/corenfc/adding-support-for-background-tag-reading) and [Android](https://developer.android.com/develop/connectivity/nfc/nfc). No physical-device result is implied by these references.

## Focused verification of this revision

The single-tag revision passed **11 NFC-only automated checks** (8 integration, 3 URL/duration) and **4 focused browser checks** using isolated fictional data. These covered opening/sign-in/cancel/refresh without attendance, outside/inside button availability, explicit check-in/check-out, one-hour duration, duplicate/concurrent and stale confirmations, and the one-link admin rotation control. The phone popups were checked at 320px and 375px; no browser page errors were recorded.

The temporary fixtures were removed and the isolated NFC configuration restored. No full app suite, 15-member QA, real-gym database access, deployment or physical tag programming was performed for this revision. Implementation is in the project source; the existing running app was not redeployed. Actual phone taps and the eventual HTTPS host remain pending.
