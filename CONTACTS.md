# Local contacts

Expand **Local contacts** below the home actions. Add a short display name and device category. The star pins favorites first. Search filters names and categories. Edit changes either field. Delete and Clear all require confirmation. Escape cancels an edit or confirmation, then closes the directory.

These names are unverified personal reminders. Verify the person separately. Connect opens an empty invite field for Windows PCs and uncategorized devices. Android is viewer-only. Get a fresh invitation and request access through the normal host approval flow. The directory never submits a connection.

## Local data

The current WebView profile holds up to 100 records under `muislink.contacts.v1` in localStorage. Each has only `label`, `kind` and `favorite`. Clearing the directory removes this key. There is no sync or remote lookup. Storage is readable by the local profile. Do not put private data in names. A user-entered word can itself be a secret and cannot reliably be recognized as one.

Names use Unicode letters and marks, spaces, apostrophes and hyphens, up to 48 UTF-16 units. Normalization uses NFKC, collapsed spaces and a lowercase duplicate check across categories. Digits, address punctuation, common secret markers and runs of 20 ASCII letters ignoring spaces and hyphens are rejected to exclude invite formats. This can also reject long ordinary names. Malformed directories stay hidden until cleared. Storage failures are reported without claiming a save.

## Integration and checks

Include `client/contacts.css` after `client/style.css` and `client/contacts.js` after `client/app.js` in the shared inline bundle for Windows and Android. The script mounts once under `#start`. The document scrolls. The form and rows shrink to available width, long labels break anywhere and action buttons wrap below each label. No overlay or additional scroll area is used.

Run `node tests/contacts.cjs` with the project Playwright installation and Edge. The isolated fixtures use the home template and simulated Windows and Android tab states. Expect both fixtures to pass with no unexpected requests, page errors or submitted joins. They do not exercise native WebView persistence or a live session. On device, reopen after a restart, check focus and tap targets with the soft keyboard visible, and verify approval on a separately arranged attended connection.
