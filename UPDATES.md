# Manual update checks

Open Settings and choose **Check for updates** outside a session. There is no startup polling. Closing Settings cancels the check. An available or mandatory release is advisory. Windows builds are unsigned and Android builds use a development key. No installer, download, external link, install report or forced interruption is enabled. A future native handoff needs explicit consent, a fixed trusted source, size and digest verification, publisher signing checks, downgrade protection and confirmation of the installed version.

## Configuration and integration

Save each platform’s key, client token and channel in the persistent `/admin` wizard. Keys accept 1–1000 ASCII letters, digits, underscores, hyphens and dots, with no leading dot. Channels accept up to 64 of the same characters, including a leading dot. Blank wizard fields preserve existing keys, tokens and channels. An unset channel omits the parameter. Check previously saved keys before upgrading because invalid keys will prevent the private configuration from loading. Missing credentials return unavailable. The wizard saves through `backend/admin_manage.go` and `adminStore.save` in `backend/admin_store.go`. Each request snapshots the platform under the store lock before networking.

Register `h.registerUpdates(mux)` in `hub.routes()` in `backend/main.go`. Include `client/updates.css` and `client/updates.js` after the base styles and app script in `build.py`. Regenerate the bundled HTML with `python build.py bundle`. Allow `https://link.muiscloud.com/v1/updates` in `connect-src` and allow only that exact subresource POST through Android `shouldInterceptRequest`. Keep navigation blocked. The hidden relay comes from `client/app.js`. Keep these allowlists synchronized when building for another relay.

Android and Windows both send version code 7 for the v0.4.0 development prerelease. `tests/updates.cjs` and `tests/integrated-features.cjs` simulate a newer v0.4.1 (code 8) response. This fixture does not indicate publication. Keep `client/updates.js`, Android and Windows metadata, fixtures and archive naming synchronized for each release.

## Request and privacy

The client posts a small JSON string as UTF-8 plain text to `/v1/updates` without cookies. It includes platform, version code and a random 128-bit ID stored in local storage on first check. Clearing app storage resets the ID. A storage failure stops the check. The relay accepts only the exact app origin, which is a browser restriction and provides no caller authentication. It limits concurrency to eight and validated checks to 60 per minute per process. Apply edge limits for public deployments. Disable body, outbound URL and authorization logging in proxies and tracing tools.

`backend/updates.go` sends the official HTTPS version GET with bearer authentication, no redirect following, a seven-second timeout and a 64 KiB body limit. AppCDN sees the ID, build, configured app and channel, and relay network address. The response exposes only a newer version code, restricted name, mandatory flag and size after checking platform, format (Android APK or Windows EXE/MSI) and digest syntax. Release identifiers, links and changelogs are discarded. A 204 means no update, 404 means unavailable, and 429 pauses that platform according to Retry-After, bounded to one day. Other failures show a generic error.

## Local verification and reading order

Read `client/updates.js` → `backend/updates.go` → `backend/admin_store.go` → `backend/updates_test.go` and `tests/updates.cjs`. Run `go test -run TestUpdates -count=1 .` from backend and `node tests/updates.cjs` from the root with the project Playwright setup and Edge. Expect a local TLS fixture to reject redirects, stale and oversized releases and suppress retries. Both browser fixtures should pass manual keyboard checks without contacting any live endpoint. These fixtures do not verify native packaging or production configuration.
