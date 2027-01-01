# Changelog

## v0.4.1 development prerelease (code 8)

- Redesigned Windows and Android connection, invitation, consent, contacts and settings screens. Windows launch dimensions follow system DPI.
- Updated remote controls and kept clipboard and audio status visible when tools collapse. Escape returns focus to Settings.
- Split browser administration into five sections with separate save controls and redesigned setup and read-only views.
- Added a synthetic screen regression suite in `tests/ui-layout.cjs`.

## v0.4.0 development prerelease (code 7)

- Added [two-way plain-text clipboard sync](README.md#clipboard-sync) with confirmation on both devices, limits and revocation. Manual sharing remains available. Files and images are excluded.
- Added Windows notification-area controls and an explicit Android picture-in-picture viewer. Android clipboard access requires foreground focus. PiP blocks remote input and disables sync.
- Added checks for stalled capture and relay rendering, and adjusted JPEG relay pacing and stale-frame handling. The reported one-minute disconnect remains unexplained. No competitive lead has been measured.
- Updated the package target to `MUISLink-0.4.0-windows-android.zip` and [manual update checks](UPDATES.md) to code 7.

## v0.3.1 development prerelease

- Improved relay frame scheduling under uneven capture times and added on-demand WebRTC frame delivery with a timed fallback.
- Added a collapsible toolbar, visible mouse mode, keyboard panning and drag cancellation on layout changes.
- Compatible peers can report deliberate stops separately from connection loss. Offline startup, expiry and timeout messages explain how to retry with fresh approval.
- Added an offline comparison fixture and extended encrypted relay tests. No competitive lead has been measured.

## v0.3.0 development prerelease

See [verification results](VERIFICATION.md) for local, synthetic and emulator test coverage. Physical-device testing remains outstanding.

- Added persistent, browser-first administration with bootstrap, connection settings, optional Pingtern monitoring and AppCDN configuration. Routine setup does not require editing `.env`; see [ADMIN.md](ADMIN.md) and [COOLIFY.md](COOLIFY.md).
- Added host selection of one display and negotiated Speed, Balanced and Detail quality presets.
- Added local, unverified contacts and advisory manual update checks; neither contacts nor updates grant access or install software. See [CONTACTS.md](CONTACTS.md) and [UPDATES.md](UPDATES.md).
- Added separately accepted, one-at-a-time file exchange up to 10 MiB in view-only sessions. Android document selection expires after two minutes, and saving a received copy disconnects first. See [TRANSFERS.md](TRANSFERS.md).
- Added separately approved Windows system-output audio in view-only sessions and silent, separately approved Windows preview-only recording. Recording has no save path. See [AUDIO.md](AUDIO.md) and [RECORDING.md](RECORDING.md).

Optional features require compatible peers. Android remains viewer-only; fresh host consent remains required. Real devices, providers, deployment, interoperability and competitive performance need further verification. See [FEATURE_MATRIX.md](FEATURE_MATRIX.md) and [COMPETITIVE_SCORECARD.md](COMPETITIVE_SCORECARD.md).

## v0.2.0 development prerelease

Historical synthetic, local and Android emulator evidence and its limitations are retained in [VERIFICATION.md](VERIFICATION.md). The recorded Android emulator session lasted 75.675 seconds; it does not establish physical-device or long-session reliability.
