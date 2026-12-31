# MUISLink

![MUISLink logo](https://raw.githubusercontent.com/muisdevop/muislink/v0.1.1/branding/wordmark.svg)

[![CI](https://github.com/muisdevop/muislink/actions/workflows/ci.yml/badge.svg)](https://github.com/muisdevop/muislink/actions/workflows/ci.yml) [![Downloads](https://img.shields.io/github/downloads/muisdevop/muislink/total)](https://github.com/muisdevop/muislink/releases)

Lightweight, attended remote desktop for Windows and Android. Share a Windows desktop, approve a connection and control it from another PC or Android phone. MUISLink uses WebRTC with encrypted WebSocket relay fallback.

**[Download v0.1.1](https://github.com/muisdevop/muislink/releases/tag/v0.1.1)** · [Deploy on Coolify](COOLIFY.md) · [Docker Compose](docker-compose.yml) · [Protocol](SPEC.md) · [Verification](VERIFICATION.md) · [Security](SECURITY.md)

## Downloads

| Component | Platform | Download |
| --- | --- | --- |
| Desktop host and viewer | Windows x64 | [MUISLink.exe](https://github.com/muisdevop/muislink/releases/download/v0.1.1/MUISLink.exe) |
| Mobile viewer and controller | Android 8+ | [MUISLinkViewer.apk](https://github.com/muisdevop/muislink/releases/download/v0.1.1/MUISLinkViewer.apk) |
| Signaling and relay server | Windows x64 | [MUISLinkServer.exe](https://github.com/muisdevop/muislink/releases/download/v0.1.1/MUISLinkServer.exe) |
| Complete bundle with notices | Windows and Android | [Download ZIP](https://github.com/muisdevop/muislink/releases/download/v0.1.1/MUISLink-0.1.1-windows-android.zip) |
| Containerized backend | Linux | [Coolify deployment guide](COOLIFY.md) |

> **Development prerelease.** Windows executables are unsigned and Android uses a development signature. Use trusted test devices and restricted networks. Review the [verification report](VERIFICATION.md) before deployment.

The Windows client requires Edge WebView2. Android uses the system WebView. The backend can run on Windows or in a Linux container. Extract the complete bundle and run the applications from the extracted folder. Paths beginning with `dist` below refer to a source build.

## Upgrading from Reach v0.1.0

Upgrade the server first. MUISLink Server accepts both client generations. The old server rejects the new client origin. Android installs as a separate application. Re-enter the server address and relay preferences on both platforms. The backend exposes a JSON health check and a WebSocket endpoint. It has no browser dashboard.

## Features

- One-time invitations and explicit host approval
- View-only sessions or interactive remote control
- Direct WebRTC and encrypted relay fallback
- Android touch and keyboard support
- Visible sharing controls and emergency stop
- Self-hosted signaling and relay with optional STUN and TURN

## Start a session on one PC

1. Open `dist\MUISLinkServer.exe` and keep its console open. It listens on `127.0.0.1:8787`. Check `http://127.0.0.1:8787/healthz` for `ok` and protocol 1.
2. Open `dist\MUISLink.exe` twice. Leave **Server** at `ws://127.0.0.1:8787` in both windows. The server and clients can run as standard users.
3. In the first window select **Share this PC** and **Create invite**. Copy the one-time invite into **Connect** in the other window. Select **Request access**.
4. Close sensitive windows. Choose **Allow viewing** for this local smoke test, then approve the native Windows prompt. The entire primary display is visible. On one PC you may see a repeating image of the viewer. Use a second device for control tests.
5. Click the red **Stop sharing** bar or press **Ctrl+Alt+End** on the host. Closing either app also ends the session. A new connection needs a new invite. Stop the server by pressing **Ctrl+C** in its console.

## Connect an Android phone

Use Android 8 or newer with a current Android System WebView. Install `dist\MUISLinkViewer.apk` on your own test phone. The APK uses a local development signature. The phone does not require screen capture or accessibility permissions.

For a USB test on a trusted PC with Android platform tools, enable USB debugging and authorize that PC on the device. With one test device attached, run these commands in the project directory.

```bat
adb install -r dist\MUISLinkViewer.apk
adb reverse tcp:8787 tcp:8787
```

Open MUISLink on the phone with the default server address and enter a fresh Windows invite. Rotate the phone to landscape to use more screen space. When the host enables control, tap or drag on the picture. The keyboard and special keys are below it. The right-click and scroll buttons use the last pointer position. Leaving the app ends the session. Remove the USB mapping with `adb reverse --remove tcp:8787` and disable debugging when finished.

## Connect separate computers or use Wi-Fi

Run one shared server on a machine both clients can reach. Provide a trusted certificate chain and matching private key for your own DNS name. A local address always refers to the device running that client. For a private network example, substitute your own hostname and files.

```bat
dist\MUISLinkServer.exe -listen 0.0.0.0:9443 -cert fullchain.pem -key server.key
```

In both clients open **Server**, enter `wss://support.example.org:9443`, and save. Use a private network or access-controlled VPN for initial trials. The server refuses non-loopback cleartext by default. The [Coolify guide](COOLIFY.md) explains how to enable private proxy mode behind an isolated TLS reverse proxy. A TLS proxy can also terminate WSS and forward `/v1` WebSocket upgrades to a loopback listener. Ensure the proxy accepts long connections and 2 MiB packets. Never disable certificate verification.

Default WebRTC uses local ICE candidates. To add STUN and coturn, configure `MUISLINK_STUN` with comma-separated `stun:` URLs, `MUISLINK_TURN` with comma-separated `turn:` and `turns:` URLs, and `MUISLINK_TURN_SECRET` with the matching coturn REST shared secret, at least 24 characters. Supply the secret via protected process configuration. Keep it off clients and out of source control. These are optional. Encrypted WebSocket relay works independently. **Use encrypted relay only** disables WebRTC negotiation and avoids exposing direct candidates to the other endpoint.

## Limits and security

- A random 20-character invite is a bearer secret. Share it privately with a known person. No account identity is verified. The host must authorize each session. Invites expire after five minutes. Paired connections expire after two hours.
- The server sees endpoints, room digests, packet types, timing and size. Signaling and fallback payloads use browser Web Crypto. Media and control over WebRTC use its built-in encrypted transports. Direct connectivity can disclose network information to the peer. Review this design before sensitive production use.
- The server keeps rooms in memory. It limits concurrent sockets, packet size and idle time. There is no administrator login, per-tenant quota or public abuse protection. Restrict access before turning on paid TURN service. A backend restart ends all sessions. Lost media falls back to relay. A lost signaling connection requires fresh consent.
- Windows capture uses GDI+ and scales the primary desktop to fit 1600 by 1000. JPEG relay and canvas-based WebRTC favor a small executable. Hardware H.264, DXGI, audio, multiple monitors, unattended access and file transfer are outside this build. Standard-user control can fail on elevated programs, secure desktops and protected content. Remote input includes touch, pointer, scrolling, text and selected special keys.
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

Use Node 22+, installed Microsoft Edge and the development tools above. Build the clients first. The test-only Windows executable generates an animated screen and acknowledges input without capturing the real desktop or sending system input. The Android test package has a separate application ID. Run integration commands one at a time because they share a port.

```bat
npm install --prefix .tools/browser --ignore-scripts --no-fund --no-audit --save-exact playwright-core@1.55.0
node --test tests\wire.test.cjs
python build.py backend
python build.py desktop --test
python build.py android --test
node tests\session.cjs
node tests\native.cjs
powershell -NoProfile -File tests\android.ps1
```

The Android script expects one configured AVD. It starts a read-only emulator on port 5580 without saving a snapshot. It does not install on a physical phone. For a release check, repeat the attended flow between two test devices and verify the stop control, network changes, mobile data and the intended TURN deployment. See `SPEC.md` for the wire contract.
