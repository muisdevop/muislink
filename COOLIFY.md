# Deploy the Reach backend on Coolify

The image runs only the Go signaling and encrypted relay server. Install the Windows and Android clients separately. Use a VPN or a proxy IP allowlist for attended trials. Reach has no account authentication or public abuse controls.

## Application settings

1. Point a DNS name such as `support.example.org` at the Coolify proxy. Create an application from the repository and choose the branch or release revision to deploy.
2. Select the Dockerfile build pack, repository root `/` as base directory and `/Dockerfile` as the Dockerfile. Keep the image entrypoint and command. Use one replica with no persistent volume. Rooms exist only in one process.
3. Set the domain to `https://support.example.org` and the exposed container port to `8787` over HTTP. Leave host port mappings empty. Terminate TLS at the proxy with a trusted certificate and enforce HTTPS. Isolate the backend network so only the trusted proxy and health probes can reach its cleartext port. Avoid shared networks with untrusted workloads.
4. Set `REACH_PRIVATE_PROXY=1` at runtime only after isolation is in place. This allows cleartext on all container interfaces. It does not authenticate the proxy. Without this exact value the image refuses its wildcard listener. The standalone binary still defaults to loopback.
5. Keep the image health check or configure HTTP GET `/healthz` on port `8787`, expected status 200, interval 15 seconds, timeout 5 seconds and three retries. Deploy and wait for healthy status.
6. Forward `/v1` unchanged with WebSocket upgrades and the original Origin header. Allow 2 MiB messages, idle periods of at least six minutes during invite setup and connections lasting over two hours. Avoid proxy login redirects on this route.

## Optional ICE services

Leave all three runtime variables unset for local ICE candidates and encrypted WebSocket fallback. For external services configure comma-separated URLs as needed.

- `REACH_STUN` can contain `stun:relay.example.org:3478`.
- `REACH_TURN` can contain `turn:relay.example.org:3478?transport=udp,turns:relay.example.org:5349?transport=tcp`.
- Set `REACH_TURN_SECRET` as a protected runtime secret matching coturn's REST shared secret. Use at least 24 random ASCII characters. Keep it out of build arguments, source, logs and client settings.

Run coturn separately with its own DNS, TLS for turns, listener ports and relay port range reachable from clients. Synchronize clocks and restrict access before enabling paid relay capacity. The Coolify HTTP proxy only handles Reach signaling and WebSocket relay.

## Verify and roll back

From an allowed network run `curl -fsS https://support.example.org/healthz` and expect `{"ok":true,"protocol":1}`. Confirm port 8787 is unreachable externally. Save `wss://support.example.org` in both clients. They append `/v1`. Create a fresh invite, approve viewing, verify video and stop sharing. Repeat with encrypted relay only. If using TURN, verify a relay allocation in coturn during a test across restrictive networks.

Before upgrades record the working revision, image and runtime settings securely. Schedule downtime and finish active sessions before replacing the instance. Avoid routing clients to two revisions simultaneously. If health or pairing fails, restore the previous runtime settings and redeploy the last healthy image from Coolify rollback history or rebuild its exact repository revision. Repeat the health and pairing checks. Restarts discard rooms and require fresh invites and consent.

## Local Docker smoke test

From the repository root run these commands. The first run should refuse the wildcard bind. The second publishes only on host loopback. Use a trusted local Docker network.

```sh
docker build -t reach-backend:local .
docker run --rm reach-backend:local
docker run --rm -d --name reach-smoke -e REACH_PRIVATE_PROXY=1 -p 127.0.0.1:8787:8787 reach-backend:local
curl -fsS http://127.0.0.1:8787/healthz
docker stop reach-smoke
```
