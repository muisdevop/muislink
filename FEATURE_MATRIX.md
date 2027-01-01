# MUISLink feature matrix and release checks

**1 January 2027 · v0.4.1 development prerelease · code 8**

The responsive interface update covers desktop and mobile connection flows, session controls, setup and browser administration. Previous physical-device results belong to the versions identified in the verification report.

These source observations supersede conflicting historical entries. See VERIFICATION.md for the current physical Android and synthetic test results. No measured competitive lead has been established.

| Area | Candidate behavior | Checks still needed |
|---|---|---|
| [Clipboard](README.md#clipboard-sync) | Both devices opt in through Chat for new plain text only. Either can revoke. Up to 16,384 UTF-16 units per copy and eight updates per direction in 10 seconds. Manual sharing remains available. | Check denial, rate limits, echo suppression, focus loss, revocation and mixed versions on real devices. |
| Windows tray | Explicit minimize, restore, stop and exit. Sharing can remain live while hidden. | Verify status, emergency stop and recovery after Explorer restarts. |
| Android PiP | Explicit visible viewing on supported devices. No remote input or clipboard sync in PiP. Clipboard requires foreground focus. No hidden service. | Check denied PiP, expansion, dismissal, lock and stop across devices. |
| Session and relay | Capture and relay rendering have separate progress checks. JPEG pacing adapts to congestion. | Measure recovery, latency and sustained delivery over real networks. The one-minute report remains unresolved. |

### 31 December 2026 · v0.3.0 development prerelease

The v0.3.0 source observations below supersede conflicting v0.2.0 and historical entries. They are not evidence of real-device verification or publication. The dated v0.2.0 results in [VERIFICATION.md](VERIFICATION.md) remain historical. No measured competitive lead is established; the [scorecard](COMPETITIVE_SCORECARD.md) is a proposed measurement protocol.

| Area | Current behavior and limits | Further evidence needed |
|---|---|---|
| Display and quality | Host selects one display before approval; Speed, Balanced and Detail negotiate with compatible peers. | Real multi-monitor, mixed-DPI, removal and quality measurements. |
| Files | One accepted file up to 10 MiB at a time, in view-only sessions. Android selects before connecting; selection expires after two minutes; saving disconnects first. [Guide](TRANSFERS.md) | Real pickers, providers, disk errors and both directions. |
| Audio | Separate host consent for Windows default output audio in view-only; no microphone endpoint. [Guide](AUDIO.md) | Real hardware, dialogs, latency and revocation. |
| Recording | Separately approved Windows view-only local preview, silent, approximately 60 seconds or 10 MiB; no save. [Guide](RECORDING.md) | Real codecs, native visibility and revoke. |
| Contacts | Local, unverified reminders; no stored invite or automatic connection. [Guide](CONTACTS.md) | Native persistence and device usability. |
| Administration | Persistent browser setup, ICE, Pingtern and AppCDN settings; manual update checks are advisory. [Admin](ADMIN.md), [updates](UPDATES.md) | Real proxy, storage recovery, monitoring and provider integration. |

The following v0.2.0 candidate table and gap descriptions are retained as historical evidence and do not describe current capabilities.

The table below preserves the **v0.1.2 comparison** for reference. The following changes supersede its baseline entries. They are source observations (C). The Android API 37 emulator sustained 75.675 seconds of viewing with 87 sampled image changes and successful touch and keyboard input afterward. See [verification evidence](VERIFICATION.md). Physical-device input, delivered network FPS, action-to-display latency and long-session reliability remain unverified. Acceptance targets are proposals.

| IDs | Candidate changes | Relevant checks |
|---|---|---|
| S, Q | Windows captures on a worker. WebRTC requests 30 FPS. Adaptive JPEG relay skips frames under pressure and decoding retains the latest pending frame. No manual quality presets. | `tests/performance.cjs`, `tests/session.cjs` |
| G, K | Relative Trackpad with speed control, Direct touch, tap, double-tap, hold, armed drag, two-finger scroll, pinch, pan, fit and 16 approved shortcuts. | `tests/pointer.cjs`, `tests/shortcuts.cjs` |
| G, K, R | WebRTC carries video only. All remote input uses the ordered encrypted WebSocket kind 3 queue. This prevents a delayed press arriving after release during video failover. The server hop can add input latency. | `tests/input-order.cjs`, `tests/session.cjs` |
| L, R | Android requests an awake screen during visible live viewing. The paired server heartbeat runs separately from forwarding. **Redeploy the backend** for this change. The exact one-minute disconnect cause remains unresolved. | `tests/android-lifecycle.cjs`, `tests/native.cjs`, `backend/ping_test.go`, `tests/soak.cjs` |
| D | Live route, frame rate, resolution, available RTT, transfer rate and duration. Detailed failure attribution remains a gap. | `tests/diagnostics.cjs` |
| B, C | Compatible peers can chat and manually share and copy text in approved sessions, including view-only. No automatic clipboard sync. | `tests/communication.cjs` |

### Remaining gaps

MUISLink does not offer full competitor parity. Based on the vendor guides linked below, examples still missing include the following.

- **AnyDesk** supports monitor switching, unattended access and Android hosting. MUISLink requires fresh Windows consent and shares the primary display only.
- **UltraViewer** documents file exchange through chat, an address book and plan-dependent recording. MUISLink chat handles text only and has no contact list or recording.
- **RustDesk** documents Android screen sharing, file management and hardware codec settings. MUISLink Android is viewer-only and lacks those transfer and codec controls.

## Historical v0.1.2 comparison

## How to read the comparison

- **H** is the Windows 10/11 x64 host. **W** is a Windows viewer using WebView2. **A** is an Android 8+ viewer using System WebView. **V** means both viewers, one per invite. **AH** is a proposed Android host.
- **T** means [the dated verification report](VERIFICATION.md) records a pass in a limited test environment. **C** means code or project documentation supports the claim, with live behavior unverified. **P** means proposed work with no baseline support established. A row can have a tested subset and a planned extension.
- **P0** blocks the responsiveness and stability milestone. **P1** follows for support workflows or gates wider distribution. **P2** requires separate scope and consent review. Priorities and thresholds are product proposals, independent of vendor performance.
- Vendor columns summarize official documentation accessed **2026-12-31**. Confidence is moderate for documented availability only. No competing product was run, timed or audited. **?** means the reviewed sources did not establish the feature. Plan, device and OS restrictions apply. Generic client settings do not establish support on every platform.

| ID · priority | MUISLink baseline and role | AnyDesk [AD] | UltraViewer [UV, UP] | RustDesk [RC, RA] |
|---|---|---|---|---|
| S · P0 streaming | T H→W WebRTC and encrypted JPEG relay, H→A emulator relay only. C primary display up to 1600×1000 | Android remote sessions | Windows remote control, Premium lists higher FPS | Windows and Android clients, hardware codec setting |
| G · P0 mouse | T basic touch/pointer. C A→H absolute touch, drag, right-click and wheel buttons. P relative pad, zoom and gesture separation | Mouse, touchpad, direct touch, hold for right-click | ? mobile | Android mouse/touch modes, two-finger right-click |
| L · P0 duration | C paired lifetime 2 h, Android activity stop ends session. One-minute complaint unresolved | Android guide discusses background interruptions | ? | ? |
| R · P0 recovery | T W fallback and renegotiation. C signaling loss ends H/V access | ? automatic recovery | Premium lists alternate route | Configurable relay server, automatic recovery ? |
| P · P0 permissions | T decline, view-only and stop in harness. C H native confirmation, banner and emergency shortcut. No unattended mode or guaranteed elevated input | Interactive and unattended access, OS prompts may remain | Local user can retake control | Permission settings, Android manual confirmation option |
| D · P0 diagnostics | C H/V route and status, server health. P timing and disconnect reasons | Android logs and trace export | ? | ? session diagnostics |
| Q · P1 quality | C H fixed JPEG quality 73, canvas stream request 15 fps, no viewer preset | Reaction, balanced and original options | Premium speed option | Display and codec settings |
| K · P1 keyboard | T V→H basic text and keys. C limited navigation/edit keys, 128 UTF-16 units per text message. P modifiers | Android keyboard and special keys | ? remote shortcuts | ? remote shortcuts |
| B · P1 clipboard | C H copies invite locally. P H↔V remote text exchange | Clipboard sync | ? | Sync setting |
| C · P1 chat | P H↔V session text | ? | In-session chat | Android sharing guide describes chat |
| F · P1 files | P H↔V approved transfers | Android file transfer | Through chat, plan-specific sizes | Android file manager and multiple selection |
| M · P1 monitors | C H primary only. P V selects among approved displays | Monitor switching | ? multiple displays | ? |
| I · P1 identity | T one-time room pairing. C no verified person or account | ID, alias and 2FA settings | Computer ID and password | ID and one-time password, Pro account |
| Z · P1 signing | C Windows client/server unsigned. T APK development v2/v3 signatures | ? signing process | ? | ? |
| E · P1 deployment | T local server. C Windows server or single Linux container, rebuilt clients for custom WSS | Managed Android clients | Premium custom branding | Self-host OSS/Pro, silent Windows install |
| A · P2 audio | P H→V system audio | Remote audio and microphone settings | PC audio by plan | Audio setting, Android internal capture 10+ |
| V · P2 recording | P V local session recording | Session recording settings | Premium recording | Recording setting |
| N · P2 contacts | P W/A local address book | ? | Address book by plan | Android history, Pro address book listed |
| O · P2 administration | C server capacity limits, no admin login, tenant quotas or dashboard. P managed policies | Android MDM with client restrictions | ? central policies | Pro console, roles and audit logs listed |
| H · P2 Android hosting | P AH→W/A attended screen sharing, control separately gated | Incoming Android 5+, control 7+ with device-dependent plugins | ? | Screen sharing Android 6+, separate input permission |
| X · P2 concurrent support | C one viewer per room. P W manages separate attended sessions | ? | Multiple computers, concurrency varies by plan | ? |

[AD]: https://support.anydesk.com/docs/anydesk-for-android
[UV]: https://www.ultraviewer.net/en/
[UP]: https://www.ultraviewer.net/en/pricing.html
[RC]: https://rustdesk.com/docs/en/client/
[RA]: https://rustdesk.com/docs/en/client/android/

Sources by column — [AnyDesk Android guide][AD] (updated 2026-05-06), [UltraViewer Windows overview][UV] and [plan comparison][UP], [RustDesk client guide][RC] and [Android guide][RA]. RustDesk Pro topics listed in navigation provide weaker evidence than a dedicated guide. UltraViewer's multiple computers claim does not establish monitor switching. No vendor claim establishes a MUISLink requirement for unattended access, elevation or permanent credentials.

## Why a session might end around one minute

No fixed 60-second live limit appears in the inspected baseline. Measure from invite creation, pairing and approval separately. A frozen image with a live route and an ended session require different investigations.

| Stage | Observed behavior | Discriminating check |
|---|---|---|
| Waiting | `backend/main.go` `newHub` permits 5 min for an invite. `hub.socket` starts its separate 25 s ping loop only after pairing. Forwarding continues while awaiting a pong. | Wait 90 s before joining locally and through the intended proxy. A proxy-only failure warrants checking idle and absolute connection limits. |
| Visible phone | `android/MainActivity.java` `onStop` invokes `window.muislinkStop()` in `client/app.js`. `checkViewer` requests an awake screen while the live viewer is visible. `onPause` clears that request. | Compare a visible phone with a 60 s sleep setting, continuous interaction and deliberate lock/Home. Correlate lifecycle events with the first stop. Preserve deliberate stop on leaving the app. |
| Live connection | `Session.start` sends every 3 s and checks for more than 15 s without authenticated inbound traffic. Server ping, write and queue waits have 8 s deadlines. Paired expiry is 2 h. | Compare active and idle cases, Wi-Fi and mobile data, direct media and forced relay. Correlate heartbeat gaps, queue pressure, socket close category and server restart time. Both routes still require signaling. |
| Windows capture | `desktop/main.cpp` `proc` stops sharing after a capture request gap over 12 s. | Compare visible, covered and minimized host windows. Separate a capture stall from a WebSocket loss using the last capture and last receive times. |

The deployed proxy configuration, device lifecycle and failure logs were unavailable. `tests/session.cjs` redirects the hosted endpoint to loopback and disables background throttling. Its recorded pass cannot establish the cause. Do not extend watchdogs or restore control automatically to mask a disconnect.

## Acceptance and test mapping

Existing harness names below identify where to extend coverage. All new scenarios are pending. **SUI** = `tests/session.cjs`, **WIN** = `tests/native.cjs`, **AND** = `tests/android.ps1` with the native harness, **WIRE** = `tests/wire.test.cjs`, **GO** = `backend/main_test.go`. Run integrations serially because they share a port. **Device** requires consenting participants, a real Windows desktop and the named viewer. Native test builds generate synthetic images and intercept input. The API 37 emulator pass did not establish Android WebRTC, real mouse accuracy, emergency stop, production TLS or external TURN.

Follow the [test procedure](README.md#test) for `tests/android.ps1`. Install the SDK emulator and API 37 Google Play x86_64 system image. The harness creates a disposable AVD on free ports 5580/5581 without using an existing device. `-Sustained` adds at least 75 seconds of synthetic motion checks and verifies the awake flag during viewing and after disconnect. The longer physical-device gates below remain separate.

### P0 release gates

Direct and relay refer to video routes throughout these gates. Both use the same encrypted WebSocket input path.

1. **S — SUI, WIN, Device.** Toggle a numbered color patch on host input. Film viewer action and returned patch together at ≥120 fps, excluding local cursor prediction. Compare baseline and candidate on identical devices, 1080p primary display and LAN ≤10 ms RTT. For W and physical A, run 100 clicks per confirmed direct and forced relay route after warmup. Report p50/p95, missing responses, delivered fps, CPU and bytes. Require no missing actions, p95 ≤150 ms direct and ≤250 ms relay, and no p95 regression. Repeat under 80 ms RTT and 1% loss, reporting separately. After removing congestion, current content must replace stale frames within 2 s. Mark unavailable routes untested.
2. **G — SUI, AND, Device.** In direct mode hit a 3×3 target grid at 100% and 150% Windows scaling in portrait and landscape, fitted and zoomed. Synthetic coordinates must land within two host pixels of expected positions. Ignore letterbox taps. In pad mode a swipe moves without pressing, a tap clicks once, double-tap clicks twice, hold or a dedicated button right-clicks once, drag ends with one release, two-finger scrolling sends wheel events without clicks and pinch changes only local zoom. Repeat 20 times per gesture. Cancel, rotate, lose capture, change route and stop mid-drag. Require no stuck button, stray click or view-only input. Retest W mouse and wheel.
3. **L — GO, SUI, AND, Device.** Join after 90 s and reject expired invites after 5 min. Run three 10 min foreground sessions per viewer and route both locally and through a trusted test proxy. Include 2 min without input with a 60 s phone sleep setting. Check changing frames and input at 65, 125 and 590 s. Require zero unexplained exits. Keep the display awake only during visible active use and restore normal sleep on exit. Verify disconnect on activity stop and test explicit visible PiP separately. Check that PiP suspends remote input, revokes clipboard sync and offers Stop. Test paired expiry with shortened server timers and one real 2 h boundary run.
4. **R — SUI, WIN, AND, Device.** Drop media while signaling stays up. Require a newly numbered relay frame within 5 s and direct retry within 30 s on a restored reachable route. Forced relay must avoid ICE. Drop signaling or restart the backend and verify stop, button release, stale invite rejection and fresh approval. Never silently resume.
5. **P — SUI, WIN, WIRE, Device.** Decline both UI and native prompts separately. Require zero frames before approval and zero accepted input in view-only on both routes, including unsolicited packets. During a drag test the banner and Ctrl+Alt+End separately. Require local revocation within 1 s, released input and no later capture. Verify denied access to protected surfaces does not trigger elevation.
6. **D — SUI, GO, Device.** Inject expiry, capture failure, network loss and overload individually. Show route, last frame age and a reason matching the observed failure or explicitly unknown. Inspect opt-in diagnostic output for elapsed times and event categories only. Fail on invite, room ID, address, credential, payload, keystroke or screen content disclosure.

### Follow-up acceptance cases

| ID | Proposed test and pass condition |
|---|---|
| Q | SUI + Device — switch speed, balanced and detail during motion and static text. Confirm lower bytes in speed mode on the same clip, readable reference text in detail mode and unchanged target mapping. |
| K | WIN + AND — enter composed Unicode, emoji across the current 128-unit boundary, navigation and Ctrl+C in a test editor. Require exact text once, released modifiers on blur and no transmission in view-only. |
| B | WIRE + Device — deny by default, confirm both directions on each device, copy multiline Unicode once and revoke from either end. Verify no echo, no Android clipboard access outside foreground focus and no further sync after revocation. |
| C | SUI + AND — exchange simultaneous Unicode messages on both routes. Require ordered delivery per sender, literal markup, clear failure on disconnect and empty history next session. |
| F | WIRE + Device — approve destination, transfer empty and 10 MiB fixtures both ways with matching hashes. Reject traversal, decline overwrite, cancel midway and verify no partial final file. Keep packets within server bounds. |
| M | WIN + Device — switch between approved mixed-DPI displays including a negative origin. Verify corner hits, no unapproved pixels and paused input when the selected display is unplugged. |
| I | GO + WIRE + SUI — reject used, expired and duplicate invites. Identify invite-only peers as unverified. If accounts ship, revoke a device and verify it loses access without weakening host consent. |
| Z | Release lab — verify expected Authenticode publisher and timestamp on both EXEs, APK certificate fingerprint and package identity, archive checksums and clean install/update. Reject a modified artifact and exclude keys and test builds. |
| E | Staging — verify health, restricted upstream, TLS, pairing, both routes, optional TURN allocation and rollback using the checkpoints below. |
| A | Device — play a test tone, approve system audio separately and mute. Require silence before approval and after mute, no microphone capture and audio/video skew ≤150 ms. |
| V | Device — require both parties' consent and persistent indicators. Deny, start, revoke and simulate full disk. Require no recording before consent, no new samples after revocation and clear save/error status. |
| N | SUI + AND — add, rename, restart and delete a contact. Verify no invite or credential stored and no automatic access from a saved entry. |
| O | GO + staging — test operator and administrator roles across two tenants. Deny cross-tenant reads and writes, enforce quotas and audit changes without session content. |
| H | Physical Android host + both viewers — deny OS capture, then allow view only. Require separate input approval, visible stop and immediate revocation on permission loss. Unsupported devices remain view-only or fail closed. |
| X | SUI + WIN — open two separately approved rooms, alternate focus and stop one. Require zero input, clipboard or frame crossover and no effect on the remaining session. |

## Compatible rollout and rollback

1. **Checkpoint before change.** Retain the known-good revision, server image, protected configuration, matching client packages and signer identities. Drain sessions. Rooms are process-local, so there are no durable room records, backfill batches or dual writes. Never migrate active consent.
2. **Expand server first.** Keep `/v1`, both exact origins `https://reach.invalid` and `https://muislink.invalid`, packet kinds 1–4 and the 2 MiB ceiling. Keep normalized 0–65535 pointer coordinates and existing button codes 0–5 for legacy peers. Translate gestures locally. Negotiate optional extensions before use, default unsupported capabilities off and put incompatible formats on a separate versioned endpoint.
3. **Reconcile configuration.** For `PRIVATE_PROXY`, `STUN`, `TURN` and `TURN_SECRET`, compare presence and effective equality privately for each `REACH_` → `MUISLINK_` pair. `setting` falls back only when the new variable is absent. Empty overrides legacy values and Compose supplies defaults. Copy one setting group at a time, validate before cutover and retain legacy values through the rollback window. Preserve `muislink.relay`, ignore saved server addresses and rebuild both clients for a custom trusted WSS origin. Reach Android installs separately. Do not assume a production signer can update a development APK.
4. **Stage and reconcile.** Use one replica, trusted TLS, an isolated upstream and unchanged `/v1` upgrades with original Origin. Allow ≥6 min idle during setup and >2 h connection duration. Query `GET /healthz` for HTTP 200, `ok=true`, `protocol=1`. Check old/old, old/new, new/old and new/new H/V pairs for each supported viewer against the compatible server. Compare attempted and successful approvals, route checks, stops and L runs by build. Require zero unexpected failures, configuration mismatches or consent violations. Check TURN independently if configured. Move from lab to one pilot cohort before general rollout.
5. **Rollback.** Halt on any failed gate. Disable new options and restore compatible clients first. An old Reach server rejects the new origin. If necessary drain again and restore the matching image and settings together. Use an installable same-signer Android recovery build with an acceptable version code or keep the separate legacy app. Repeat health, pairing, L, P and R with fresh invites. Retire old settings and protocol support only after supported clients have migrated and rollback is no longer needed.

## Maintainer reading order

1. [README](README.md), [SPEC](SPEC.md) and [verification](VERIFICATION.md) define the supported roles, wire contract and evidence boundaries.
2. `client/index.html` → `client/app.js` `begin`, `Session.start`, `request` → `desktop/main.cpp` `receive`, `consent` → `Session.live`. The generated `.work/assets/index.html` is consumed by the browser harness. Change source assets and rebuild packaged clients.
3. For a tap, follow `client/pointer.js` pointer handlers → `click` → `button` → `send` → `client/app.js` `input` → `client/media.js` `MediaRoute.input` → `Session.send(3, m)` → ordered encrypted WebSocket queue via `backend/main.go` `hub.socket` → host `Session.input` → WebView2 bridge → native `input` → Windows `SendInput`. The returning image follows `Session.capture` → native `receive` → `grabFrame` → `capture` and `encodeJpeg` → `Session.frame` → `MediaRoute.frame` → canvas/video. Inspect `tests/session.cjs`, then `tests/native.cjs` and `tests/android.ps1`.
4. For teardown, follow `android/MainActivity.java` `onStop`, client `stop`, native `revoke` and server `hub.remove`. The relay preference uses local storage. Room state ends with the socket. Read [Coolify guidance](COOLIFY.md) and [Compose configuration](docker-compose.yml) before testing proxy behavior.
