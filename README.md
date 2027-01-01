# MUISLink

![MUISLink logo](https://raw.githubusercontent.com/muisdevop/muislink/v0.1.1/branding/wordmark.svg)

[![CI](https://github.com/muisdevop/muislink/actions/workflows/ci.yml/badge.svg)](https://github.com/muisdevop/muislink/actions/workflows/ci.yml) [![Downloads](https://img.shields.io/github/downloads/muisdevop/muislink/total)](https://github.com/muisdevop/muislink/releases)

Lightweight, attended remote desktop for Windows and Android. The MUISLink v0.4.1 development prerelease shares one approved Windows display with one Windows or Android viewer. Video uses WebRTC with encrypted WebSocket fallback; remote input uses the ordered encrypted WebSocket in either route. Android is viewer-only.

## v0.4.1 development prerelease (code 8)

Windows and Android now share a redesigned connection screen, responsive session controls and visible clipboard and audio indicators. The browser dashboard separates Overview, Connections, AppCDN, Pingtern and Account. Redeploy the server to update the dashboard.

### Remote desktop features

The viewer has a collapsible mouse toolbar and clearer disconnect guidance. A previous v0.4.0 physical Android test build passed a 125-second session using synthetic Windows frames over an ADB tunnel. See [feature matrix](FEATURE_MATRIX.md), [changelog](CHANGELOG.md), and [competitive scorecard](COMPETITIVE_SCORECARD.md). No measured competitive lead has been established.

- The Windows host selects one display before native approval when multiple displays are present. A new session and approval are needed to change the shared display. The viewer can select Speed, Balanced or Detail quality; a compatible host must negotiate the setting. Actual delivery depends on devices and network.
- View-only blocks remote input. Compatible peers can exchange chat and explicitly shared text. One file at a time, up to 10 MiB, can be offered and accepted in either direction only in view-only sessions; saving is a separate action. See [file exchange](TRANSFERS.md).
- Android selects an outgoing document before connecting; selection expires after two minutes and is cleared on session end or failed connection. To save a received file, Android disconnects first and opens the document picker. Provider and lifecycle behavior needs physical-device testing.
- System audio is off by default and requires a separate host approval for each request in a live view-only session. It captures the Windows default output mix, not a microphone endpoint; calls and notifications in that mix may be audible. Either party can stop it. See [audio](AUDIO.md).
- Windows-to-Windows view-only recording requires host approval per clip and provides local preview only, without audio or a save path. Clips end with the session and are limited to approximately 60 seconds or 10 MiB. See [recording](RECORDING.md).
- [Local contacts](CONTACTS.md) are unverified reminders, stored only in the local WebView profile; they neither store invites nor grant access. Manual [update checks](UPDATES.md) are advisory and do not download or install updates.

For self-hosting, the supplied Compose deployment provides browser-first administration at `/admin`, including connection settings, Pingtern monitoring and AppCDN credentials, without routine `.env` editing. Follow [administration](ADMIN.md) and [Coolify setup](COOLIFY.md) for persistent storage, protected bootstrap, TLS and network restrictions. Configure an external Pingtern HTTP check for `/healthz`; an optional push heartbeat is configured in the dashboard. AppCDN settings enable manual update checks and do not publish releases.

**[Download v0.4.1](https://github.com/muisdevop/muislink/releases/tag/v0.4.1)** · [Deploy on Coolify](COOLIFY.md) · [Docker Compose](docker-compose.yml) · [Protocol](SPEC.md) · [Verification](VERIFICATION.md) · [Security](SECURITY.md)

## Session verification

In v0.3.0 the Android API 37 emulator sustained 75.745 seconds of viewing with 91 sampled image changes and successful touch and keyboard input afterward. See [verification evidence](VERIFICATION.md). Physical-device responsiveness, sustained network frame rates and the cause of the reported disconnect around one minute remain unverified. See the [feature matrix and release checks](FEATURE_MATRIX.md) for gaps against AnyDesk, UltraViewer and RustDesk. Full competitor parity remains in development.

**Operators must redeploy the backend** to get the separate WebSocket heartbeat loop. Drain sessions first because restarting invalidates active invites and sessions. Check `/healthz`, then pair with a new invite. Updating clients alone leaves the old server behavior in place.

## v0.4.1 downloads

| Component | Platform | Download |
| --- | --- | --- |
| Desktop host and viewer | Windows x64 | [MUISLink.exe](https://github.com/muisdevop/muislink/releases/download/v0.4.1/MUISLink.exe) |
| Mobile viewer and controller | Android 8+ | [MUISLinkViewer.apk](https://github.com/muisdevop/muislink/releases/download/v0.4.1/MUISLinkViewer.apk) |
| Signaling and relay server | Windows x64 | [MUISLinkServer.exe](https://github.com/muisdevop/muislink/releases/download/v0.4.1/MUISLinkServer.exe) |
| Complete bundle with notices | Windows and Android | [Download ZIP](https://github.com/muisdevop/muislink/releases/download/v0.4.1/MUISLink-0.4.1-windows-android.zip) |
| Containerized backend | Linux | [Coolify deployment guide](COOLIFY.md) |

> **Development prerelease.** Windows executables are unsigned and Android uses a development signature. Use trusted test devices and restricted networks. Review the [verification report](VERIFICATION.md) before deployment.

The Windows client requires Edge WebView2. Android uses the system WebView. The backend can run on Windows or in a Linux container. Extract the complete bundle and run the applications from the extracted folder. Paths beginning with `dist` below refer to a source build.

## Upgrading from Reach v0.1.0

Upgrade the server first. MUISLink Server accepts both client generations. The old server rejects the new client origin. Android installs as a separate application. Previous server addresses are ignored. Relay preferences remain available under Settings. The backend exposes a JSON health check and a WebSocket endpoint. The server also supports a browser administration dashboard when persistent storage is configured.

## Features

- One-time invitations and explicit host approval
- View-only sessions or interactive remote control
- WebRTC video with encrypted JPEG relay fallback
- Android touch and keyboard support
- Visible sharing controls and emergency stop
- Self-hosted signaling and relay with optional STUN and TURN

## Start a session

Both release clients automatically connect to the hosted MUISLink service. A trusted TLS certificate is required. No local server or USB port forwarding is needed for hosted sessions.

1. Open MUISLink on the Windows host and select **Share this PC** then **Create invite**.
2. Share the one-time code privately. Open MUISLink on another Windows PC or Android phone and enter the code under **Connect**. Select **Request access**.
3. Close sensitive windows. Approve viewing or control on the host, choose one display if prompted, and confirm the Windows prompt. Only the approved display is shared.
4. Use **Stop sharing** or press **Ctrl+Alt+End** on the host to disconnect. A new session requires fresh consent.

## Using MUISLink on a phone

After the host grants control, tap **?** for gesture help. Swipe the controls sideways to reveal more buttons.

- In **Trackpad**, slide one finger to aim without clicking. Adjust **Speed** for finer movement. Tap once to click, twice to double-click or hold to right-click. Switch to **Direct** to point where you touch the image.
- Select **Drag**, slide one finger and lift to release. Scroll vertically with two fingers or use the arrow buttons. **Left**, **Right click** and **Double click** act at the pointer.
- Pinch or use **+** and **−** to zoom locally. Select **Pan** to move the enlarged view and **Fit** to reset. These viewing tools also work in view-only sessions.
- Use **Keyboard** to type. Open **Shortcuts** for Ctrl+C/V/X/A/Z/Y/F, arrows, Home, End, Page Up, Page Down and Delete. Copy and paste operate on the Windows host's clipboard.
- Open **Chat** on either compatible client, including in view-only sessions. Type or paste a message and choose **Send chat** or **Share text**. The recipient can choose **Copy text**. This manual fallback works without enabling sync. If copying selects the text, use the device’s Copy command or Ctrl+C. Session messages clear on disconnect, but copied text can remain on the recipient's device.

### Clipboard sync

1. In an approved view-only or control session, open **Chat** on both compatible devices. Sync starts off. Choose **Enable clipboard sync (both directions)** and confirm locally on each device. Wait until both show **Sync on**.
2. Copy new plain text. It can replace the other device’s clipboard, including while the Windows window is hidden. Avoid copying secrets. Sync skips duplicate or invalid text and limits each direction to eight updates per 10 seconds and 16,384 UTF-16 code units per copy. Files and images never sync automatically.
3. Choose **Disable clipboard sync (both directions)** on either device or end the session to stop. This cannot erase earlier copies. To send one item without sync, paste it into **Chat**, choose **Share text** and have the recipient select **Copy text**.

### Windows tray and Android picture-in-picture

On Windows, right-click the MUISLink notification icon and choose **Minimize to tray**. Sharing can continue. Click the icon to restore the window or use **Stop sharing**, **Stop session** or **Exit MUISLink** in the tray menu. Hiding the window stops system audio and cancels recording.

On Android, keep MUISLink in the foreground and focused for clipboard access. Losing focus can revoke sync. Select **Picture-in-picture** (PiP) in the live viewer on supported devices to keep video visible while using another app. Requesting PiP disables clipboard sync and suspends remote input. Use **Stop** in the PiP controls to disconnect. Expand the viewer to interact again and re-enable sync on both devices if needed. Android settings can block PiP. There is no invisible background service. Stopping the activity can end the session. Android requests an awake screen only during visible, resumed live viewing.

### Checking a slow screen update

Open **Connection diagnostics** during motion. Record route, FPS, resolution, transfer rate, duration and round-trip time if available. Host FPS counts encoded frames. Viewer FPS counts decoded WebRTC frames or received relay frames. Neither the local pointer nor network round-trip time measures how long a click takes to appear in the returned image.

Windows captures on a worker thread. WebRTC requests 30 FPS from the canvas. Actual delivery depends on both devices and the network. The JPEG relay slows under congestion and discards stale frames as it recovers. A host capture stall or a relay viewer that stops drawing frames for more than 15 seconds can end the session even when heartbeats arrive. Reconnect with a fresh invite and approval. Compare the same action in a fresh session with **Use encrypted relay only** enabled. If the image freezes, note whether the session ends or stays connected, the elapsed time and any phone lock or network change. Keep invites and screen contents out of reports.

## Self-hosting

The published applications use `wss://link.muiscloud.com` and append `/v1`. To use another service, change the `server` constant in `client/app.js` to your trusted WSS origin and rebuild both clients. For a local development build on one PC use `ws://127.0.0.1:8787` and start `MUISLinkServer.exe`. See the [Coolify guide](COOLIFY.md) for reverse proxy setup. The URL is hidden from the interface but visible in source and network traffic.

Default WebRTC uses local ICE candidates. To add STUN and coturn, configure `MUISLINK_STUN` with comma-separated `stun:` URLs, `MUISLINK_TURN` with comma-separated `turn:` and `turns:` URLs, and `MUISLINK_TURN_SECRET` with the matching coturn REST shared secret, at least 24 characters. Supply the secret via protected process configuration. Keep it off clients and out of source control. These are optional. Encrypted WebSocket relay works independently. **Use encrypted relay only** disables WebRTC negotiation and avoids exposing direct candidates to the other endpoint.

## Limits and security

- A random 20-character invite is a bearer secret. Share it privately with a known person. No account identity is verified. The host must authorize each session. Invites expire after five minutes. Paired connections expire after two hours.
- The server sees endpoints, room digests, packet types, timing and size. Browser Web Crypto protects signaling, remote input and relayed frames. WebRTC carries encrypted video only. The candidate sends all mouse, keyboard and shortcut events through one ordered WebSocket queue (kind 3). This prevents a delayed mouse press from arriving after its release when video switches routes. The extra server hop can increase input latency even with direct video. Direct connectivity can disclose network information to the peer. Review this design before sensitive production use.
- The server keeps rooms in memory. It limits concurrent sockets, packet size and idle time. Browser administration is available with persistent storage; per-tenant quotas and comprehensive public abuse protection are not provided. Restrict access before turning on paid TURN service. A backend restart ends all sessions. Lost media falls back to relay. A lost signaling connection requires fresh consent.
- Windows capture uses GDI+ and shares one host-selected display. Speed, Balanced and Detail presets cap capture at 1024×640, 1600×1000 and 2560×1600 respectively. JPEG relay and canvas-based WebRTC favor a small executable. Hardware H.264, DXGI, unattended access and Android hosting are outside this candidate. Standard-user control can fail on elevated programs, secure desktops and protected content. Remote input includes touch, pointer, scrolling, text and selected special keys.
- Windows requires 64-bit Windows 10/11 with the Microsoft Edge WebView2 Runtime installed. Keep system WebViews updated. The EXEs are unsigned. Do not distribute the development keystore, passwords, test binaries or `.work` directory.

## Build on Windows

Use Visual Studio 2022 Build Tools with desktop C++ and the Windows SDK, Python 3.10+, a current JDK, and Android SDK platform 36 with Build Tools 36.0.0. Put `adb`, `java`, `javac`, `jar` and `keytool` on PATH. The setup step downloads the pinned Go toolchain and Microsoft WebView2 SDK locally and checks their SHA-256 digests. The Go module lock file pins the WebSocket dependency. Android is built directly with Android SDK tools.

```bat
python build.py all
python package_release.py
```

The archive contains the applications, documentation, dependency notices and a SHA-256 manifest. After extracting it, run the applications from the extracted folder. In a source checkout these same files are under `dist`.

Individual targets are `setup`, `backend`, `desktop`, `android` and `bundle`. Release artifacts go to `dist`. The generated local Android development key and password stay in `.work`. Retain them privately if you want to update the same development install. A production release needs separately managed signing keys.

## Test

Use Node 22+, installed Microsoft Edge and the development tools above. For Android tests, install Android Emulator and the API 37 Google Play x86_64 system image (`system-images\android-37.0\google_apis_playstore\x86_64`) in the SDK containing the `adb` on PATH. Keep ports 5580 and 5581 free. No preconfigured AVD is required. The test-only Windows executable generates an animated screen and acknowledges input without capturing the real desktop or sending system input. The Android test package has a separate application ID. Run integration commands one at a time because they share a port.

```bat
npm install --prefix .tools/browser --ignore-scripts --no-fund --no-audit --save-exact playwright-core@1.55.0
node --test tests\wire.test.cjs tests\input-order.cjs
node tests\android-lifecycle.cjs
node tests\performance.cjs
python build.py backend
python build.py desktop
python build.py android
python build.py desktop --test
python build.py android --test
node tests\pointer.cjs
node tests\shortcuts.cjs
node tests\communication.cjs
node tests\diagnostics.cjs
node tests\session.cjs
node tests\native.cjs
powershell -NoProfile -File tests\android.ps1
```

`tests\android.ps1` cold-boots a disposable emulator, checks startup of `dist\MUISLinkViewer.apk`, then runs the separate test APK against the synthetic Windows host. It verifies the temporary device identity and cleans up after the run. Allow up to seven minutes for boot. Use `-BootOnly` to check emulator startup without installing apps.

For the longer check, replace the last command with `powershell -NoProfile -File tests\android.ps1 -Sustained`. This samples moving frames for at least 75 seconds, checks `KEEP_SCREEN_ON` during viewing and after disconnect, and exercises touch and keyboard input. It cannot establish physical-phone reliability.

`tests\input-order.cjs` simulates a delayed press across video failover, congestion and recovery without a network or real desktop. For a release check, repeat the attended flow between two test devices and verify the stop control, network changes, mobile data and the intended TURN deployment. See `SPEC.md` for the wire contract.
