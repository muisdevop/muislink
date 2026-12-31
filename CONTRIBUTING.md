# Contributing to MUISLink

For suspected vulnerabilities, follow [the security policy](SECURITY.md) privately. For other bugs, include the smallest reproducible example and your platform in an issue.

## Before opening a pull request

Keep changes focused and add a regression test for fixes. Use Go as specified in [backend/go.mod](backend/go.mod) and Node.js 22 or newer. From the repository root, run the wire test without installing npm packages.

```sh
node --test tests/wire.test.cjs
```

Run the backend checks from the Go module directory.

```sh
cd backend
go vet ./...
go test -race ./...
```

The race detector requires a supported platform with cgo and a C compiler. If unavailable locally, run `go test ./...` and check the Linux CI result for races.

For client changes, follow the [Windows and Android test instructions](README.md#test). Use only consenting test participants and verify that stopping sharing ends access. Update [SPEC.md](SPEC.md) and test both endpoints when changing the wire protocol.

Describe the reason for the change, how you tested it and any remaining gaps. Keep generated binaries, local signing material, live invites and private session data out of commits and attachments.
