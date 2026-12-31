# Encrypted relay resilience

Run `node tests/network-resilience.cjs dist/MUISLinkServer.exe` from the repository root with Node 22+ and allow 900 seconds. The test starts a disposable backend through `tests/soak.cjs`, with inherited MUISLink and Reach configuration removed. The backend and TCP proxy use dynamic IPv4 loopback ports. The clients use `client/wire.js` and synthetic 8 KiB frames. No desktop capture, input, device access or production endpoint is needed.

## Expected behavior

A single foreground Node session must remain authenticated for at least 600 seconds. Both peers must exchange encrypted heartbeats every three seconds, with no authenticated gap over 15 seconds. The viewer must receive every frame in sequence. A forwarding pause of at least five seconds must hold traffic and drain within five seconds after release. The proxy also adds a 50 ms wait per TCP chunk in each direction for roughly 30 seconds. Frame generation stops at session seconds 120–190 and 420–490 while heartbeats continue.

A separate unused invitation must expire near five minutes (299–305 seconds from ready). Joins after expiry and host termination must be unavailable. A new invitation requires a new encrypted hello and view-only allow before a test frame is sent. Returning from the fixture then kills the child server with the fresh pair connected. Both peers must close within five seconds in each termination case. No tracked client or proxy sockets may remain. A nonzero exit indicates failure.

## Observed on Windows

Node v22.23.5, existing `dist/MUISLinkServer.exe` SHA-256 `9d7362cca9fd0e008e247964aab8188312069649d97263e0b65fa1988571f937`. One run passed with exit code 0 in 600,639 ms. Times use a monotonic clock rounded to milliseconds. Paired values list host then viewer.

| Check | Observation |
| --- | --- |
| Foreground traffic and final drain | 600,168 ms, 2,258 sent and 2,258 received in order |
| Authenticated heartbeats | 199 sent per peer, 199 received per peer |
| Largest authenticated receive gaps | 7,135 ms and 5,311 ms |
| Bidirectional forwarding pause | 5,107 ms, 25 frames held, drain confirmed after 15 ms |
| Delayed forwarding | 148 frames sent during 30,078 ms of added delay |
| Frame idle windows | 686 frame-generation cycles skipped across two windows |
| Unused invitation | Expired at 300,000 ms, late join unavailable |
| Host ended session | Both closed in 2 ms, codes 1000 and 1006, stale join unavailable |
| Fresh pairing followed by server loss | One frame delivered after fresh consent, closure in 3 ms and 2 ms, both codes 1006 |
| Cleanup | No tracked sockets remained and the child exited |

Code 1006 indicates loss without a normal WebSocket close handshake. The viewer observed this even on host termination. The check establishes prompt transport shutdown, not a graceful close on both sides or a particular UI message.

## Scope

The earlier `tests/reliability.cjs` check covered a 90-second invitation wait behind a 60-second idle proxy and 130 seconds of paired traffic. This adds over 4.6 times as much paired time, a measured interruption with queued traffic, delayed forwarding, frame-idle intervals, real invitation expiry, stale joins and abrupt process loss. The pause preserves TCP connections. The harness does not test reconnection after a broken link, the two-hour paired lifetime, physical Wi-Fi, mobile background behavior, WebRTC or UI consent. Synthetic peers explicitly perform the consent exchange. The delay is applied per chunk and does not represent a measured network RTT.
