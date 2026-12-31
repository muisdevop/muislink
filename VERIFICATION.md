# MUISLink 0.1.2 development build

Tested on 31 December 2026 using Windows 11 x64 and a read-only Android API 37 emulator. The download sizes exclude the operating system runtime. Windows uses installed Microsoft Edge WebView2. Android uses the system WebView.

| Artifact | Bytes | Result |
|---|---|---|
| MUISLink.exe | 270,848 | 264.5 KiB, x64, below the 7 MiB full-client target |
| MUISLinkServer.exe | 7,900,672 | Separate x64 backend, localhost health response verified |
| MUISLinkViewer.apk | 29,270 | Android v2 and v3 development signatures verified, installed and started |

## Hosted endpoint

The release clients use the hosted WSS endpoint automatically. The integration harness verifies the requested URL and absence of the address field, then redirects only the test socket to a local backend. These session tests do not establish production TLS or public-network reliability.

## Evidence

- `backend/main_test.go` checked malformed, unknown and duplicate invites, single-viewer pairing, two-way packets, timeout, peer cleanup and generation of distinct temporary TURN credentials. The release server responded on loopback and rejected an external cleartext listener.
- `tests/wire.test.cjs` checked invite format, direction-separated keys, wrong key, changed payload and header, replay, binary round trip and length limits.
- `tests/session.cjs` exercised the bundled UI in Edge. Decline, view-only, WebRTC, pointer and keyboard, fallback to relay, renegotiation after forced peer loss and revocation passed.
- `tests/native.cjs` launched the Win32 test host and packaged Windows viewer. The native test host generated moving images using GDI+ and received pointer and keyboard events in an input sink. View-only mode blocked an unsolicited input packet. Windows used WebRTC with relay-only mode tested separately.
- `tests/android.ps1` installed and started the signed Android build on API 37. A separate debug package with the same client assets ran the session checks. The emulator received frames and sent approved touch and key events over the encrypted WebSocket relay. Host stop disconnected the phone. Direct Android WebRTC was not established during that check.

## Limits of this evidence

The tests used synthetic screen content and intercepted input. They did not transmit a real desktop, approve a native sharing dialog on behalf of a user, or type into other applications. A manual test with consenting participants is still needed for live capture, DPI and cursor accuracy, system input and the emergency shortcut. No physical phone, external TURN service, carrier network, corporate proxy, production certificate or geographically distributed server was used. No production reliability percentage or latency target has been demonstrated. The Windows binaries are unsigned and the APK uses a development key.
