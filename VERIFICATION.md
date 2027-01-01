# MUISLink v0.4.1 development prerelease

## Responsive interface verification

- Physical Infinix X6812 over Wi-Fi debugging with synthetic Windows frames and an ADB-tunneled encrypted relay passed 125.016 seconds of continuous viewing with 153 sampled screen changes. View-only restrictions, Direct tap, Trackpad drag, keyboard input and Stop passed.
- Native Android picture-in-picture continued updating with remote input blocked. A focused shutdown retest confirmed activity and window removal in 1.094 seconds, followed by successful cleanup. The harness now distinguishes historical display-freeze attribution from live Android windows. Real Internet latency and real clipboard contents were not tested.

- Windows x64 client 534,016 bytes, Android viewer 78,422 bytes and Windows server 8,586,240 bytes. The release and test clients embed identical HTML assets. Android v2 and v3 development signature checks passed.
- `node tests/ui-layout.cjs --screenshots` passed 168 synthetic screen states using Windows and Android fixtures, including enlarged text, long labels, keyboard focus, invitations, consent, live sessions and collapsed controls.
- `node tests/mobile-workspace.cjs` passed at 320×568, 740×320, 768×1024 and 1440×900. A narrow toolbar previously cancelled Drag when its label changed. The regression now requires the desktop bounds to remain stable and Drag to stay armed.
- Recording layout, synthetic clipboard adapters, picture-in-picture, update fixtures, integrated features, session feedback, relay and WebRTC support sessions passed. The administration browser journey covered navigation, separate saves, authentication, storage persistence, logout and the read-only console using temporary local infrastructure.
- Windows binaries are unsigned. No live administration deployment or matched competitor benchmark is claimed.

# Historical verification for v0.4.0

Verified on 1 January 2027 using Windows x64, Edge WebView2 and a physical Android 11 viewer.

## Build evidence

| Artifact | Bytes | Verification |
|---|---:|---|
| MUISLink.exe | 502,784 | Windows x64, product version 0.4.0 |
| MUISLinkViewer.apk | 70,230 | Version code 7, development APK v2/v3 signatures |
| MUISLinkServer.exe | 8,534,528 | Backend build and Go tests passed |

All four release and test clients contained the same bundled client HTML. The Android test package was separately identified as debuggable and the distribution APK was not debuggable. Windows executables remain unsigned.

## Clipboard and multitasking

- Synthetic Windows and Android clipboard adapter tests passed consent, revocation before and after encryption, Unicode validation, echo suppression, malformed-message rejection and cleanup. The Windows synthetic native harness passed tray, lock-registration, prompt and pending-copy checks. Android debug builds disable native clipboard access.
- A physical Android 11 test sustained 125.655 seconds of encrypted relay viewing with 155 sampled motion changes. Direct tapping, Trackpad drag, intercepted Enter and view-only rejection passed. The floating window continued displaying all eight sampled changes with remote input blocked.
- The original shutdown assertion incorrectly treated retained Android PiP action and wake-lock metadata as live resources. Offline regression fixtures now distinguish those records from active windows, focus and activity entries. A focused physical rerun verified host shutdown, eight changing PiP samples, zero matching live activities and windows after 1,065 ms, and complete test cleanup.
- Repeat offline checks with `node tests/physical-android.cjs --check-guards`. The physical harness requires the reviewed test artifacts and the authorized, unlocked Wi-Fi debugging device. `--run-physical --pip` includes the sustained session. `--run-physical --pip-shutdown` isolates shutdown.
- Real cross-device clipboard reads and writes, production tray interaction, Android behavior on other manufacturers and public-network performance remain unverified. Android clipboard synchronization requires foreground focus. PiP is visible viewing only.

## Streaming and regression checks

The synthetic Balanced jittered relay benchmark compared the v0.3.1 media implementation with the candidate over three runs of 25 trials. Mean p95 input-to-frame detection improved from 95.4 to 75.8 ms and sampled FPS increased from 17.4 to 19.9. The steady Balanced relay improved from 87.7 to 66.3 ms. Speed relay p95 increased from 60.0 to 62.9 ms and Speed WebRTC p95 increased from 86.7 to 91.4 ms. These measurements exclude physical input and display scanout.

Repeat with `node tests/interactive-latency.cjs --baseline=v0.3.1 --runs=3 --trials=25` and again without the baseline option.

Windows synthetic WebRTC, all 11 integrated feature checks, 23 session-feedback cases and 19 media, input-order and stall checks passed. Browser checks also covered chat, manual text sharing, picture-in-picture, four viewport sizes and update fixtures.

The offline competitive scorer passes synthetic regression cases. No matched competitor measurements or verified competitive margin are available. See [scoring instructions](https://github.com/muisdevop/muislink/blob/v0.4.0/benchmarks/SCORING.md).

# Historical MUISLink v0.3.1 development build

The Windows x64 client is 423,936 bytes. The Android viewer is 62,038 bytes with version code 6 and verified development v2/v3 signatures. Windows executables remain unsigned.

- In the synthetic 640 × 360 jittered Balanced relay fixture, the mean of three 25-trial p95 values fell from 137.4 ms to 91.4 ms. This measures browser input to detection of a changed frame. It excludes physical input and display scanout. Run `node tests/interactive-latency.cjs --baseline --filter="Relay balanced (jittered)"` and repeat without `--baseline` to compare the v0.3.0 media module with the current one.
- The final physical Android API 30 test viewer sustained 125.311 seconds with 154 sampled motion changes over an encrypted ADB-tunneled relay. The Windows test host generated synthetic frames and intercepted input. View-only rejection, toolbar collapse, Direct tap, Trackpad drag, Enter, viewer and host stop, screen-awake release and complete cleanup passed. A preliminary run left a temporary Windows profile, which was removed before the successful rerun. The test and distribution builds contained identical bundled client HTML. This does not measure public-network performance or physical finger-to-display latency.
- Windows native synthetic WebRTC, relay fallback and recovery passed. A separate synthetic 640 × 360 browser session sampled 28 FPS over WebRTC and 17 received FPS over relay. These are single-run observations. The backend executable is 8,534,528 bytes. Production backend source is unchanged from v0.3.0.
- The local encrypted relay test delivered 2,258 of 2,258 frames over 600.168 seconds. The forwarding pause preserved TCP connections. See [network test details](https://github.com/muisdevop/muislink/blob/v0.3.1/NETWORK_RESILIENCE.md).
- Four browser viewport fixtures passed toolbar and gesture checks. All eleven integrated feature checks passed, including simulated AppCDN updates. Peer-stop and failure feedback was tested with a simulated server and older clients.

No matched competitor scores, physical click-to-display timings or public-network reliability results were obtained. The [offline fixture](https://github.com/muisdevop/muislink/tree/v0.3.1/benchmarks) supports future matched trials.

# Historical MUISLink v0.3.0 development build

Verified on 31 December 2026 using Windows x64, Edge, WebView2 and a disposable Android API 37 emulator.

## Current artifacts

| Artifact | Bytes | Evidence |
|---|---:|---|
| MUISLink.exe | 411,648 | Windows x64 release client |
| MUISLinkServer.exe | 8,534,528 | Windows signaling and relay server |
| MUISLinkViewer.apk | 57,942 | Development signature verified using APK v2 and v3 |

## Current verification

1. `tests/media-performance.cjs` measured simulated relay recovery of 1,435 ms in three runs, down from 8,050 ms. This is a scheduling benchmark. Physical input-to-display latency remains unmeasured.
2. `tests/reliability.cjs` verified a 90-second invitation wait through a simulated 60-second idle proxy followed by a 130-second session. All 637 synthetic frames arrived with 43 authenticated heartbeats each way and zero idle drops.
3. `tests/native.cjs` verified Windows WebRTC, view-only rejection, approved synthetic pointer and keyboard delivery, and termination.
4. `tests/android.ps1 -Sustained` verified 75.745 seconds of encrypted relay viewing with 91 sampled position changes. Touch and keyboard reached the isolated input sink. Screen-awake flags cleared on disconnect and the disposable emulator was removed.
5. `tests/integrated-features.cjs` passed eleven combined checks including three quality presets, a verified 70,001-byte synthetic transfer, consent and revocation for audio and recording, contact persistence, simulated updates and cleanup.
6. `tests/transfers.cjs` and `tests/android-files.cjs` verified empty and 10 MiB synthetic files, integrity, expiry, explicit approval, cancellation and stale callbacks. File exchange currently requires view-only sessions.
7. `tests/recording-layout.cjs` passed eight host and viewer layouts using actual browser pointer hit testing. Recording provides a bounded in-memory preview for supported view-only Windows sessions.
8. `tests/admin-browser.cjs` passed three consecutive runs covering setup, login, persistent settings, masking, mobile layout and logout. `tests/compose-admin.ps1` verified restricted storage, container recreation, proxy enforcement and unpublished ports.
9. Pingtern and AppCDN integration tests used simulated providers. Live credentials, delivery and production configuration have not been verified. Update checks do not install applications.
10. Mobile precision fixtures reached all 36 simulated targets within two host pixels. Audio tests used generated samples. Physical monitors, document dialogs, sound devices, phone accuracy and real-network performance remain unverified.

The Windows executables are unsigned and the APK uses a development key. Upgrade the backend before clients. The browser administration wizard is documented in [ADMIN.md](ADMIN.md). Competitive results remain inconclusive under the [100-point scorecard](COMPETITIVE_SCORECARD.md).

## Historical v0.2.0 development build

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
