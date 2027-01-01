# Deploy MUISLink on Coolify

Use one Compose application for the Go relay and its administration dashboard. Install the Windows and Android clients separately. No manual `.env`, host directory or shell setup is required. Keep attended trials behind a VPN or an IP allowlist. The dashboard password protects administration only.

## Create the application

1. Point a dedicated hostname such as `support.example.org` at your Coolify proxy. In **Projects**, open the project and environment, choose **New Resource → Public Repository**, enter `https://github.com/muisdevop/muislink` and select `main` or the release revision containing [docker-compose.yml](docker-compose.yml).
2. Choose **Docker Compose** as the build pack. Set **Base Directory** to `/` and **Docker Compose Location** to `/docker-compose.yml`. Save. Use one replica. Leave host port mappings empty.
3. Under **Domains**, assign `https://support.example.org:8787` to `muislink`. The port selects the internal HTTP upstream. Users connect over HTTPS/WSS on 443. Require a trusted certificate and force HTTPS. Restrict `/admin` to operators before first deployment.
4. Isolate the upstream network from untrusted workloads. Compose defaults `MUISLINK_PRIVATE_PROXY` to `1`, permitting a wildcard HTTP listener on the private network. Anyone reaching that listener can forge proxy headers. Have the proxy strip incoming `X-Forwarded-Proto` and set exactly one value of `https` for TLS requests. Preserve the external Host, Origin, cookies, Authorization, X-MUISLink and X-CSRF. Disable caching and request tracing for administration. Keep application logs private and disable shared log forwarding before deployment.
5. Forward `/v1` unchanged with WebSocket upgrades and the original Origin. Allow 2 MiB messages, at least six minutes idle during invites and connections over two hours. Avoid login redirects on this route.
6. Choose **Deploy** and wait for **Healthy**. Open `https://support.example.org/healthz` and expect HTTP 200 with `{"ok":true,"protocol":1}`. The image probes this endpoint internally. Confirm there is no public listener on 8787.

## Create the administrator

1. In a private browser session on the allowed network, open `https://support.example.org/admin`. Confirm the certificate and **Set up MUISLink** screen. If an existing installation shows setup, stop and check its volume before continuing.
2. In a second tab open the application in Coolify, select **Logs** and choose the running `muislink` service. Find the latest startup line containing `setup code (valid 15 minutes)`. Copy only the code into **Setup code**. Never share logs, screenshots or the code. Clear the clipboard after use. If expired before setup, restart the service and use the newest code.
3. Enter a unique password of at least 16 characters and at most 256 UTF-8 bytes in **New password** and **Confirm password**. Save it in a password manager and choose **Create administrator**. There is no web reset bypass.
4. Open **Connections** and choose **Save connections** after editing network settings. In **AppCDN**, configure Android and Windows as needed and choose **Save AppCDN**. Check each confirmation before choosing **Sign out**. Sign back in with **Administrator password → Sign in** and verify URLs, channels and saved-secret indicators. Blank secret fields retain saved values. See [Administration](ADMIN.md) for monitoring and session details.

Leave STUN and TURN lists empty for local ICE candidates and encrypted WebSocket fallback. For external ICE, enter comma-separated URLs such as `stun:stun.example.org:3478` and `turns:relay.example.org:443?transport=tcp`. TURN requires a matching coturn REST secret of at least 24 printable non-space ASCII characters. Operate coturn separately with DNS, TLS, synchronized clocks and reachable listener and relay ports. Keep old credentials valid while existing rooms drain.

## Storage and verification

Compose creates the project-scoped `muislink-data` named volume automatically. Docker initializes a fresh volume from the image directory at `/data` with owner `65532:65532` and mode `0700`. The service runs as that user with a read-only root filesystem. Keep the same application, volume and Docker host across redeployments. Existing volumes retain their permissions. Never mount a second directory over the volume or share it between running processes.

Protect the volume and encrypted backups like credentials. `admin.json` uses mode `0600` and contains a password verifier and recoverable service secrets. Record the volume identity in Coolify before changes. A redeploy should require sign-in again and preserve settings. Unexpected setup or startup failure warrants checking the mount and backup before any writes.

Release clients use `wss://link.muiscloud.com`. For another domain update the `server` constant in `client/app.js` and rebuild both clients. They append `/v1`. Test a fresh invite, consent, video and stop sharing. Repeat with encrypted relay only. If TURN is enabled, verify an allocation across restrictive networks.

## Migration and rollback

1. Record the last working revision, image, client builds, proxy configuration and protected runtime settings. Finish active sessions and stop the old writer. Take a protected backup of existing storage and retain the original unchanged. Rooms and admin sessions are transient.
2. For Reach, copy `REACH_PRIVATE_PROXY`, `REACH_STUN`, `REACH_TURN` and `REACH_TURN_SECRET` to the corresponding `MUISLINK_` names in Coolify **Environment Variables**. Use protected runtime values. Only absent new variables fall back to legacy names and Compose explicitly supplies them. Enable proxy mode only after isolation. For an environment-only installation, first setup imports valid ICE values. Saved settings then take precedence. Remove redundant overrides only after verification. An optional `MUISLINK_ADMIN_TOKEN` grants separate read-only access and must be revoked independently.
3. For a previous bind mount, changed project or new host, restore the stopped installation's configuration into the target named volume using your storage backup and restore interface before serving traffic. Preserve ownership and modes above. If the destination volume needs creating first, deploy behind a closed access rule, stop the service and restore before opening access. Never bootstrap over an existing installation. There is one configuration file and no dual-write or room backfill.
4. Start one instance. Verify health, existing password, saved URLs, channels and secret indicators, then redeploy once and verify again. Protocol 1 accepts `https://reach.invalid` and `https://muislink.invalid`. Check old and new clients before switching traffic. Retain old settings, storage and builds through the rollback window.
5. On any mismatch, unexpected setup, health or pairing failure, stop the new instance. Restore the previous volume or snapshot, runtime values and proxy configuration together. Use Coolify rollback history or redeploy the exact saved revision. Restore compatible clients because the old Reach server rejects the new origin. Check health and fresh pairing again before reopening traffic. Never delete storage as a troubleshooting step.

## Disposable local regression check

From the repository root on Windows with local Docker Desktop in Linux container mode, Compose and Node 22, run `powershell -NoProfile -ExecutionPolicy Bypass -File tests\compose-admin.ps1`. Expect PASS results for isolation and bootstrap, recreation and persistence, then cleanup. The test sends HTTP inside the container to exercise proxy-header handling. Verify the real certificate, network restrictions and WebSocket routing separately in Coolify.
