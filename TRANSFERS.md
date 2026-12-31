# Attended file exchange

`build.py` and `tests/support-session.cjs` include `transfers.css`, `transfers.js` and `android-files.js` in matching order. `client/app.js` starts transfers in `Session.live`, routes live transfer packets through `Session.receive` before media signaling and stops transfers before clearing `current`, including failed connection attempts.

## Reading order

1. `client/transfers.js` mounts Files in `start`. Both live, view-only endpoints advertise `transfer` version 1 `hello`. Legacy peers ignore it in `client/media.js` `signal`. Control sessions stay disabled because Windows SendInput can activate consent buttons. Enabling control sessions needs native input isolation covering the host UI and dialogs.
2. `offer.onclick` sends a basename and size only. `accept.onclick` authorizes one in-memory file. `handle` tracks increasing sender IDs and exact byte offsets. `processFile` reads the selected file after approval. `pump` waits for socket capacity and one acknowledgment per 48 KiB chunk. `Session.send` uses `client/wire.js` `seal` and `open` through the existing relay. The idle deadline is 90 seconds per step.
3. `digest` checks SHA-256 over the complete bytes. A match confirms integrity only. Each endpoint holds one file up to 10 MiB plus temporary Web Crypto or Blob copies. `save.onclick` requests a browser download only on user action. Discard and `stop` release references and revoke the object URL. No persistent history or transfer logging. Cancellation cannot retract a download already requested.
4. Run `node tests/transfers.cjs` with Node 22. Expect encrypted loopback in both directions, exact output bytes, malformed packet rejection and cleanup. DOM and downloads are simulated. Verify keyboard operation, narrow layouts, real dialogs, overwrite refusal, disk-full handling and disconnect on devices separately.

## Platform boundaries

On Windows, `client/transfers.js` creates a fresh Blob URL for each verified save and sets `transferPanel.dataset.saveUrl` and `saveSize` before the download click. `desktop/download.h` checks the live view-only session, URL and byte count before choosing, staging and publishing a new file. **Save a copy** stays visible and disabled while pending. Only `save:completed:<url>`, `save:cancelled:<url>` or `save:failed:<url>` for the active attempt can report a result and enable another attempt. Discard and teardown request `save:cancel:<url>` before revocation. The browser fallback can only report a download request.

`tests/transfers.cjs` simulates WebView2 callbacks, retries, stale results and cleanup. `tests/android-files.cjs` checks that selection expiry immediately removes the outgoing filename and disables the offer while preserving an independently verified incoming copy.

On Android, choose one document before connecting. `android/MainActivity.java` opens `ACTION_OPEN_DOCUMENT` and reads a known-size document up to 10 MiB into memory. `client/android-files.js` receives 48 KiB chunks over a message port targeted to the bundled page. The selection expires after two minutes. In a view-only session, open Files and explicitly offer it once. Ending the session or failing to connect clears the selection.

After SHA-256 verification, **Disconnect and save a copy** ends the session before `ACTION_CREATE_DOCUMENT`. Cancelling discards the copy. Reconnecting requires a fresh invite. Only granted document URIs are accepted. The destination must support read/write access, report zero initial bytes and support sync. Partial-write deletion is best effort. WebView file and content access remain disabled and `onStop` still ends sessions.

Run `node tests/android-files.cjs` and `node tests/android-lifecycle.cjs` for simulated adapter and lifecycle checks. Real provider errors, lock/Home behavior and picker dialogs require separate device checks.
