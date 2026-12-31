# MUISLink • attended remote support

## Decision and scope

A new workspace has no existing client, server or data to migrate. The first release lets a person at a Windows PC explicitly share their primary display with a second Windows PC or Android phone. Both clients use the WebRTC implementation already installed with WebView2 or Android System WebView. The Windows host uses native capture and input. A Go service pairs the clients, supplies optional ICE servers, and can forward encrypted traffic if the WebRTC route fails. This keeps the first build independent of a public cloud account.

Release clients connect to `wss://link.muiscloud.com/v1` automatically and ignore previously saved server addresses. The standalone backend defaults to loopback. Internet deployments require a trusted WSS endpoint and an operator decision on location, capacity and access controls. The installer, public infrastructure, unattended access, elevation, Android hosting, file transfer, audio and clipboard synchronization are outside this attended prototype. No production signing key is provided. Release size, actual device performance and TURN reachability must be measured.

## Flow

1. Start the backend. Both apps use the same server address. Windows creates a fresh invite and passes the entire code privately to the viewer.
2. A viewer enters the code. Both apps authenticate signaling with a key derived locally from the invite. The Windows user can decline, allow viewing, or enable control. Only a native Windows approval can enable capture or input. The host can end sharing immediately.
3. Start with encrypted relay frames while WebRTC negotiates. Prefer a working WebRTC route. Fail back to the encrypted relay on media or ICE failure and retry ICE. If the pairing connection closes, revoke access and require a new invitation. A terminated session never silently reopens.

## Wire contract v1

The desktop and phone embed the same local client. GET /healthz returns a minimal status and protocol version. WebSocket /v1 accepts one JSON registration, {"op":"create","room":"<64 lowercase hex>"} or {"op":"join","room":"<64 lowercase hex>"}. The room is the SHA-256 digest of a domain-separated, random 20-character base32 invite. Only the digest leaves either client during registration. Never log invites, room IDs, credentials, packets or display content.

The host receives {"op":"ready"}. Once a single viewer is present both parties receive {"op":"paired","ice":[]} with an optional array of RTCIceServer entries. An expired or unknown code returns {"op":"error","reason":"unavailable"}. Another host trying to register the same room receives {"op":"error","reason":"busy"}. Malformed or unsupported registrations fail closed. Registrations cannot be retried on the same socket. A live invite admits only one viewer. Closing either socket destroys the association. Invite wait and session lifetime are bounded. Protocol-incompatible clients use a new endpoint in future.

Paired sockets carry bounded binary packets. Use Web Crypto HKDF-SHA256 with distinct direction labels to derive AES-256-GCM keys from the invite. Bind packet kind and sequence number as additional authenticated data. Reject replays and corrupt data. Signaling includes the viewer request, explicit approval or rejection, WebRTC description and candidates, and route health. Relay packets carry compressed screen frames and permitted input. DTLS-SRTP protects WebRTC media and DTLS protects its control channel. No input is accepted without current host approval. Control messages use normalized screen coordinates and a limited keyboard vocabulary. Release held buttons and keys when control ends.

## Acceptance and verification

1. Run the backend tests for malformed registration, wrong invite, duplicate host, single viewer, packet exchange, expiry and peer cleanup. Check /healthz on the built executable.
2. Run producer and consumer tests against the same envelope format. Verify key agreement, wrong-key rejection, replay rejection and absence of plaintext on the relay.
3. Build an x64 Windows EXE. Verify native host and viewer startup, approval, a visible stop control and revocation. Use synthetic frames and a test input sink for unattended tests.
4. Build and sign a development APK. Launch on an emulator, join the backend and check frame display, touch mapping and keyboard input.
5. Exercise direct WebRTC, forced encrypted relay and route interruption. Verify refusal and disconnect stop sharing. Record untested public-network and physical-device scenarios separately.
6. Record total release bytes, runtime prerequisites, startup commands and reproducible test steps. Compare Windows download size with the 4 MiB support and 7 MiB full-client budgets.
