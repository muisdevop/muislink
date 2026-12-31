# Attended Windows system audio

Audio starts off for every session. Only live view-only sessions are eligible. The viewer chooses **Listen to PC audio** in the scrolling desktop controls. The host reviews the request and must separately choose Yes in a Windows dialog that defaults to No. The host can decline without opening that dialog.

The red Windows strip shows **Stop audio** during capture. Click it to revoke audio while leaving the display shared. The viewer can stop listening independently. Stop sharing or Ctrl+Alt+End ends the session. Hiding the page, minimizing the host, losing the indicator or missing heartbeats also stops audio. Starting again requires fresh approval. Audio is never added to the built-in video recording or saved by this feature.

## Scope and limits

`desktop/audio.h` opens the current default multimedia render endpoint using shared WASAPI loopback. All apps playing through that output may be heard, including calls and notifications. The feature never opens a microphone endpoint. Audio routed by other software into the output mix can still be heard. Changing the default output does not migrate an existing stream. Stop and request again to select the new default.

Supported mix formats are 32-bit floating point, 1–8 channels, 16–96 kHz. Unsupported devices or initialization failures leave audio off. Silence can yield no packets. The UI thread polls a bounded capture buffer, averages channels and samples, and quantizes to unsigned mono PCM. This is intended for basic listening. Timer jitter, network congestion and packet boundaries can cause gaps. There is no synchronized A/V clock, echo cancellation or automatic recovery.

## Integration and protocol

Read `client/app.js` Session.live, Session.receive and stop first, then `client/audio.js` start, native and play, followed by `desktop/main.cpp` receive, bannerProc and revoke and `desktop/audio.h` approveSound and audioCommand. `client/audio.css` styles the dynamically inserted controls.

- Call `window.MUISLinkAudio?.start(this)` in live after mode and media are set. Call `window.MUISLinkAudio?.stop()` before clearing current.
- Dispatch `if(kind===1&&window.MUISLinkAudio?.receive(this,m))return;` before media.signal in the live receive path.
- Append `audio.js` and `audio.css` after the recording assets in `build.py` bundle. Both platforms consume the generated HTML. The existing Windows libraries suffice.
- The native host announces `audio:ready:<generation>` after view approval. Native ask, pull and off messages carry that generation and a request ID. A single outstanding pull limits bridge traffic.
- `client/wire.js` carries version 1 `op: audio` objects over the existing authenticated kind 1 channel. Both peers advertise hello. Older peers can ignore it. Requests use increasing IDs, followed by allow or stop, then alive and numbered frame messages. No viewer playback context is created before a trusted click.
- Each 40 ms frame holds 640 bytes at 16 kHz, encoded as 856 base64 characters. The host drops frames if another send is queued or the WebSocket buffer reaches 64 KiB. The viewer bounds scheduled sources and rejects malformed, duplicate and stale frames. Already transmitted audio cannot be recalled.
- A request expires after 30 seconds. Live peers send a heartbeat every second and expire after four seconds without one. Native polling expires after two seconds without pulls, checked on the next pull or watchdog tick.

## Verification

Run `node tests/audio.cjs`. Expect PASS for negotiation, trusted actions, synthetic PCM, pressure, revoke, timeout and cleanup. The test uses a fake WebView bridge, a synthetic 400 Hz tone and a fake playback sink. It never opens a device. `MUISLINK_TEST` compiles out WASAPI, generates a synthetic tone and retains the existing native input interception. Never run a release capture session as an automated test.

Compile test and release separately using the flags and libraries in `desktop/build.cmd` with isolated object and executable paths. Compilation alone does not verify physical device compatibility, dialog interaction, output quality or latency.
