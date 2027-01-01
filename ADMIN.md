# MUISLink administration

Open `https://your-host/admin`. With persistent storage configured, first launch asks for a one-time setup code from the private backend startup log and a new administrator password. Use a unique password of at least 16 characters and at most 256 UTF-8 bytes. Confirm it and choose **Create administrator**. You can then manage connections, AppCDN and your password in the browser. No `.env` editing is needed for routine changes.

The random code expires after 15 minutes. Before setup, restart to issue a fresh code. After setup the existing configuration disables bootstrap across restarts. Protect startup logs as secrets. Do not forward them to shared logging services or paste them into reports. A missing volume can look like a new installation. Verify the mount before proceeding if setup appears unexpectedly. A corrupt configuration stops startup. There is no web password reset bypass.

## Container setup

Deploy the repository docker-compose.yml as a single instance behind the Coolify HTTPS proxy. Compose creates a persistent named volume mounted at /data. The image initializes the directory with restricted permissions for its non-root service account. Keep this volume when redeploying. Open /admin and follow the setup wizard using the one-time code from the protected Coolify service logs. See [Coolify setup](COOLIFY.md) for migration and rollback. No manual directory creation or environment file editing is required for the supplied Compose deployment.

Use a private TLS reverse proxy with an operator network or VPN allowlist for `/admin`. Isolate port 8787 from other clients. Overwrite `X-Forwarded-Proto` with exactly `https` on HTTPS requests and deny cleartext administration. Preserve the external Host including any nonstandard port, Origin, cookies, Authorization, X-MUISLink and X-CSRF. Disable caching, body tracing and logging of credentials, headers and query strings. Use a dedicated trusted origin. The internal HTTP `/healthz` probe stays unchanged. Alternatively use `-cert` and `-key` directly and adapt the container health probe for trusted HTTPS. Never expose the data directory through a web server.

## Storage and sessions

`admin.json` is written through a private temporary file and replacement, mode 0600 on Unix. Passwords use PBKDF2-HMAC-SHA256 with a random salt and 600,000 iterations. TURN and AppCDN credentials must remain recoverable and are stored in cleartext inside the restricted file. Encrypt the volume and backups and limit access to both. Restore a trusted backup with the service stopped. Do not share this directory between processes.

One administrator session is active at a time. Signing in or rotating the password replaces the session. **Sign out** invalidates it. Sessions expire after 30 minutes or on restart. The Secure, HttpOnly, SameSite=Strict host cookie and in-memory CSRF token protect changes. Management POSTs require same-origin JSON with a custom header and are capped at 16 KiB. The dashboard shares 60 requests per minute and limits credential attempts to five per minute, resetting failures on success. Restrict traffic upstream to prevent lockouts.

## Settings

Initial setup imports valid `MUISLINK_STUN`, `MUISLINK_TURN` and `MUISLINK_TURN_SECRET` values. Stored settings take precedence after setup. Keep environment values valid or remove them after migration. Enter up to 12 comma-separated URLs per list, for example `stun:stun.example.org:3478` and `turns:relay.example.org:443?transport=tcp`. TURN requires a matching shared secret of at least 24 printable non-space ASCII characters. Empty URL lists disable those servers. Each room keeps its configuration from invitation creation. Keep the old TURN credential valid at the provider while old sessions finish.

`appcdn.android` and `appcdn.windows` each contain `key`, `clientToken` and `channel`. Channels accept up to 64 ASCII letters, digits, dots, underscores or hyphens. Secret fields accept up to 1000 printable non-space ASCII characters. Blank keys, client tokens, channels and TURN secrets retain saved values. The UI returns only `keySet`, `clientTokenSet`, `turnSecretSet`, URLs and channel names. Use **Save connections** in Connections and **Save AppCDN** in AppCDN. Each action saves only its own section. Unsaved edits in the other section stay in the form. Saving settings does not publish releases. A manual update check in a client queries AppCDN through the backend. See [Update checks](UPDATES.md).

## Pingtern monitoring

For external availability monitoring, create an HTTP check in Pingtern for `https://your-public-relay-host/healthz`, expect HTTP 200 and attach an alert channel. Use the public relay hostname if the admin host is private. Keep `/admin` restricted.

For optional process heartbeats, create a push check in Pingtern. In **Administration → Pingtern monitoring**, paste its private URL, select 1, 5, 15 or 60 minutes and choose **Save monitoring**. Scheduling starts disabled. **Test connection** sends one real success check-in to the saved URL even while disabled. Choose **Refresh status** after up to eight seconds. To schedule, select **Enabled** and save. Match the Pingtern interval and allow grace for network delays and restarts. The first automatic GET occurs after one interval. Select **Disabled** and save to cancel scheduling. A blank URL preserves the saved value. Protect `admin.json` and backups because the URL is stored in cleartext. Rotate a compromised URL in Pingtern and replace it here.

The [Pingtern v0.10.2 reference](https://pingtern.com/llms-full.txt) specifies `https://pingtern.com/ping/<uuid>`. Only that base path with a hyphenated UUID and default HTTPS port is accepted. Redirects are blocked. No session data, cookies or request body are sent. Pingtern sees the server's outbound IP and request time. A 2xx response marks successful delivery. Other responses and network errors count as delivery failures. The [documented `/fail` suffix](https://pingtern.com/) reports a failed job. A stopped process is detected through missed heartbeats, so the relay does not send `/fail` on transport errors. Status timestamps reset on restart or URL replacement. The schedule and URL persist. Run `go test -run TestPingtern -count=1 .` from `backend` for mocked checks.

## Compatibility and checks

With no `MUISLINK_DATA_DIR` and no `MUISLINK_ADMIN_TOKEN`, `/admin` returns 404. A token alone enables the original read-only snapshot page. Supply 32 cryptographically random bytes encoded as 64 hex characters through the runtime secret manager. With both configured the browser uses password setup while the existing `GET /admin` Bearer API remains read-only. Rotating the password does not revoke this separate environment credential. Remove or rotate it separately and restart. Never put credentials in URLs.

Health indicates the relay handler responds. Counts cover paired and waiting rooms, successful binary relay writes and bytes in both directions, and the first disconnect category per room. Direct WebRTC traffic is excluded. Counters reset on restart. `/healthz` and `/v1` remain independent.

From `backend` run `go test -run TestAdminWizard -count=1 .` for bootstrap, session, storage and redaction checks. Run `go test -count=1 ./...` and `go vet ./...` for the full backend.
