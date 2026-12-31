# MUISLink v0.2.0 development build

Verified on 31 December 2026 on Windows 11 x64 using Microsoft Edge, WebView2 and a disposable Android API 37 emulator. Windows and Android client sizes exclude the installed system WebView runtimes.

## Artifacts

| Artifact | Bytes | Result |
|---|---:|---|
| MUISLink.exe | 302,592 | Windows x64, 295.5 KiB |
| MUISLinkServer.exe | 7,901,184 | Windows x64 signaling and relay server |
| MUISLinkViewer.apk | 37,462 | Android development signature verified using APK v2 and v3, installed and launched |

## Responsiveness and connection duration

1. `tests/performance.cjs` exercises synthetic frame scheduling and congestion. A 600-frame relay-only mock workload reduced host-side JPEG decodes from 600 to zero and increased forwarded frames from 200 to 300. These counts describe a mock workload. WebRTC requests up to 30 FPS.
2. `tests/support-session.cjs` observed 24 FPS over WebRTC and 14.8 received FPS over relay in a local synthetic 640 × 360 test. These are single-run samples. Forced-relay host statistics can be unavailable because the host skips JPEG decoding. Viewer diagnostics remain available.
3. `tests/soak.cjs` exercised authenticated synthetic traffic for over 130 seconds. The public backend delivered 638 of 638 frames. The local backend delivered 639 of 639 frames before and after the heartbeat change. Each run received 43 authenticated heartbeats in both directions.
4. `backend/ping_test.go` reproduced a forwarding stall when a peer delayed a WebSocket pong. The revised server forwarded frames while awaiting the response and retained the dead-peer deadline. All eight backend tests passed. The public soak exercised the existing hosted backend. Redeploy the updated backend to activate this fix.
5. `powershell -NoProfile -File tests/android.ps1 -Sustained` verified 75.675 seconds of live Android viewing over the local encrypted relay with 87 sampled position changes. Touch and keyboard input reached the isolated Windows input sink afterward. Android KEEP_SCREEN_ON was present during viewing and cleared after the host disconnected. The release package launched and a separate test package exercised the client assets. The temporary emulator was removed.

No fixed one-minute session cap was found. The original reported disconnect was not reproduced. The server's paired-session limit remains two hours. Physical Android behavior, mobile network changes and the live reverse proxy's timeout configuration still require evidence.

## Functional evidence

- `tests/wire.test.cjs` checks invite parsing, authenticated packet direction, payload integrity, replay rejection and length bounds.
- `tests/session.cjs` checks declined access, relay viewing, control restrictions, direct WebRTC video, pointer and keyboard delivery, fallback, renegotiation and stop.
- `tests/native.cjs` checks packaged Windows WebView2 clients, native synthetic capture, view-only rejection, approved input delivery and host termination.
- `tests/pointer.cjs` checks trackpad and direct input, clicks, gesture cancellation, scrolling, pinch, pan, view-only restrictions and viewport sizes. Regressions cover pending movement when adding a second finger and sequential two-finger scrolling.
- `tests/input-order.cjs` checks press and release ordering during failover, congested dragging, shortcut order and inactive or view-only guards. Input uses the ordered encrypted WebSocket channel even while WebRTC carries video. This can introduce additional network latency.
- `tests/shortcuts.cjs` checks all 16 approved shortcuts, native allowlist consistency, malformed messages, focus and view-only restrictions.
- `tests/communication.cjs` and `tests/support-session.cjs` verify encrypted bidirectional chat, explicit Unicode text sharing, local typing isolation, bounded messages, manual clipboard fallback and cleanup. Integration clipboard handling was simulated.
- `tests/diagnostics.cjs` checks statistics, route changes, cleanup, keyboard access and responsive layouts.
- `tests/android-lifecycle.cjs` checks live-viewer screen-awake conditions and lifecycle safeguards.

## Evidence limits

The tests used generated screen content and intercepted input. They did not capture a user's real desktop, send system input into other applications or approve a production sharing prompt. Physical phone testing, Android direct WebRTC, measured click-to-visible-response latency, extended reliability, multiple hardware configurations, public TURN and congested mobile networks remain unverified. The Windows binaries are unsigned. Android uses a development key.

See [FEATURE_MATRIX.md](FEATURE_MATRIX.md) for remaining functionality and acceptance criteria across AnyDesk, UltraViewer and RustDesk.
