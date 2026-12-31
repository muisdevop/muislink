# MUISLink • attended remote support

## v0.3.0 changes

This section supersedes conflicting v0.2.0 scope statements below; those sections preserve historical design and evidence. The application remains attended, with one Windows host and one Windows or Android viewer. Android cannot host. The Windows user chooses one display before native approval; changing it requires a fresh session. View-only rejects remote input. Compatible peers may exchange chat and explicit text; file exchange is limited to live view-only sessions, one file up to 10 MiB at a time, with recipient acceptance and separate save. Android document selection expires after two minutes, and saving a received document disconnects first. See [transfers](TRANSFERS.md).

Speed, Balanced and Detail presets target maximum capture dimensions of 1024×640, 1600×1000 and 2560×1600. They are negotiated with a compatible host; their impact on delivered quality and latency remains to be measured. Audio requires separate host consent in view-only, captures the default Windows output mix and can be revoked. Windows viewer recording is view-only, separately approved, silent and preview-only, bounded to approximately 60 seconds or 10 MiB. See [audio](AUDIO.md) and [recording](RECORDING.md).

Persistent storage enables browser administration and one-time bootstrap; connection, Pingtern and AppCDN settings are managed in the browser. Manual update checks are advisory and do not install releases. The `/v1` protocol and existing encrypted packet kinds remain; optional features negotiate version 1 and unsupported peers do not gain them. Older Reach and MUISLink clients require compatibility testing against the v0.3.0 server; an old Reach server rejects the newer origin. See [administration](ADMIN.md), [deployment](COOLIFY.md), [updates](UPDATES.md) and [contacts](CONTACTS.md).

[Verification](VERIFICATION.md) covers v0.3.0 synthetic and emulator scenarios alongside historical results. Physical-device behavior and a competitive lead remain unverified. See the [scorecard](COMPETITIVE_SCORECARD.md).

## Decision and scope

The v0.2.0 development prerelease lets a person at a Windows PC explicitly share their primary display with a second Windows PC or Android phone. Both clients use the WebRTC implementation already installed with WebView2 or Android System WebView. The Windows host uses native capture and input. A Go service pairs clients, supplies optional ICE servers and forwards encrypted signaling and remote input throughout the session. It also forwards encrypted JPEG frames while WebRTC video is unavailable or disabled. This keeps the first build independent of a public cloud account.

Release clients connect to `wss://link.muiscloud.com/v1` automatically and ignore previously saved server addresses. The standalone backend defaults to loopback. Internet deployments require a trusted WSS endpoint and an operator decision on location, capacity and access controls. The installer, public infrastructure, unattended access, elevation, Android hosting, file transfer, audio and clipboard synchronization are outside this attended prototype. No production signing key is provided. Release size, actual device performance and TURN reachability must be measured.

## Flow

1. Start the backend. Both apps use the same server address. Windows creates a fresh invite and passes the entire code privately to the viewer.
2. A viewer enters the code. Both apps authenticate signaling with a key derived locally from the invite. The Windows user can decline, allow viewing, or enable control. Only a native Windows approval can enable capture or input. The host can end sharing immediately.
3. Start with encrypted relay frames while WebRTC negotiates. Prefer a working WebRTC route. Fail back to the encrypted relay on media or ICE failure and retry ICE. If the pairing connection closes, revoke access and require a new invitation. A terminated session never silently reopens.

## Wire contract v1

The desktop and phone embed the same local client. GET /healthz returns a minimal status and protocol version. WebSocket /v1 accepts one JSON registration, {"op":"create","room":"<64 lowercase hex>"} or {"op":"join","room":"<64 lowercase hex>"}. The room is the SHA-256 digest of a domain-separated, random 20-character base32 invite. Only the digest leaves either client during registration. Never log invites, room IDs, credentials, packets or display content.

The host receives {"op":"ready"}. Once a single viewer is present both parties receive {"op":"paired","ice":[]} with an optional array of RTCIceServer entries. An expired or unknown code returns {"op":"error","reason":"unavailable"}. Another host trying to register the same room receives {"op":"error","reason":"busy"}. Malformed or unsupported registrations fail closed. Registrations cannot be retried on the same socket. A live invite admits only one viewer. Closing either socket destroys the association. Invite wait and session lifetime are bounded. Protocol-incompatible clients use a new endpoint in future.

Paired sockets carry bounded binary packets. Use Web Crypto HKDF-SHA256 with distinct direction labels to derive AES-256-GCM keys from the invite. Bind packet kind and sequence number as additional authenticated data. Reject replays and corrupt data. Signaling includes the viewer request, explicit approval or rejection, WebRTC description and candidates, and route health. WebRTC carries video only, protected by DTLS-SRTP. WebSocket kind 2 carries JPEG frames. For every video route, `MediaRoute.input` submits all approved pointer, wheel, key, typed text and shortcut events to `Session.send(3, m)`. Its ordered WebSocket queue serializes encryption and transmission so a delayed mouse-down cannot arrive after its release across video failover. The server hop can add input latency. Kind 4 carries client heartbeats. No input is accepted without current host approval. Control messages use normalized screen coordinates and a limited keyboard vocabulary. Release held buttons and keys when control ends.

## v0.2.0 behavior

The service address stays hidden in the UI. Redeploy the backend after draining sessions to enable its separate heartbeat loop. After pairing, `hub.socket` in `backend/main.go` sends one WebSocket ping at a time every 25 seconds with an 8-second timeout. The forwarding loop can drain the relay queue while awaiting a pong. Ping failure cancels the connection. The five-minute invite and two-hour paired limits remain unchanged.

`desktop/main.cpp` runs capture and JPEG encoding on a worker, coalesces requests and discards results from revoked sessions. `Session.frame` accounts for capture time when scheduling the next request. `client/media.js` requests 30 FPS via `captureStream(30)`. Relay pacing adjusts to queue and socket pressure, dropping frames before encryption. While decoding, only the latest pending frame is retained. Diagnostics use local relay counters or WebRTC statistics for frame rate, dimensions, throughput and available RTT, alongside route and duration. These samples do not establish delivered network FPS or action-to-display latency.

`client/pointer.js` maps relative Trackpad movement and absolute Direct touches to the existing normalized pointer format. Tap, double-tap, hold, armed drag and two-finger scrolling produce mouse actions with control approval. Pinch, pan and fit change the local viewport from 1× to 6× without requiring control. `client/shortcuts.js` accepts `{ "t": "shortcut", "name": "Ctrl+C" }` and other approved names only during live control. Windows checks the same list before injection. It covers Ctrl+C/V/X/A/Z/Y/F, the four arrows, Home, End, PageUp, PageDown and Delete.

`client/communication.js` advertises `communication` version 1 over encrypted kind 1 signaling after approval. Compatible peers can exchange `chat` (2,048 UTF-16 units) and `sharedText` (16,384 units) with increasing message IDs in either direction, even in view-only sessions. Sending and copying are explicit. Session history is cleared at teardown. No automatic clipboard access or remote typing follows receipt.

`android/MainActivity.java` checks for a visible live viewer while resumed, clears the keep-screen-on request on pause and requests disconnect on `onStop`. The Android API 37 emulator sustained 75.675 seconds of viewing with 87 sampled image changes and successful touch and keyboard input afterward. See [verification evidence](VERIFICATION.md). Physical-device behavior and the exact cause of the reported one-minute disconnect remain unresolved. See [release checks](FEATURE_MATRIX.md) for proposed tests and remaining scope.

## Acceptance and verification

1. Run the backend tests for malformed registration, wrong invite, duplicate host, single viewer, packet exchange, expiry and peer cleanup. Check /healthz on the built executable.
2. Run producer and consumer tests against the same envelope format. Verify key agreement, wrong-key rejection, replay rejection and absence of plaintext on the relay.
3. Build an x64 Windows EXE. Verify native host and viewer startup, approval, a visible stop control and revocation. Use synthetic frames and a test input sink for unattended tests.
4. Follow the [Windows test procedure](README.md#test) to build both Android packages and run `tests/android.ps1 -Sustained`. The harness creates a disposable API 37 Google Play x86_64 AVD using the SDK emulator and system image. Check startup, moving frames for at least 75 seconds, awake flag activation and release, touch and keyboard input.
5. Run `node --test tests/input-order.cjs` for synthetic input ordering and permission checks. Exercise WebRTC video, forced encrypted relay and video interruption in integration tests. Verify that a delayed press precedes its release through failover. Verify refusal and disconnect stop sharing. Record untested public-network and physical-device scenarios separately.
6. Record total release bytes, runtime prerequisites, startup commands and reproducible test steps. Compare Windows download size with the 4 MiB support and 7 MiB full-client budgets.
