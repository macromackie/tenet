# Tenet documentation

Run `mise run build` and `mise run web` from the repository root. The web build runs the mail provider example against the standalone candidate and writes eight pages to ignored `workspaces/web/dist/`.

Serve that directory with a static host that resolves directory indexes. The homepage works without JavaScript. Only its playback controls use the browser bundle.

Run `mise exec -- bun test workspaces/web/test/docs.test.ts` after building. The [documentation contract](.contracts/documentation/CONTRACT.md) covers the command reference, executable examples and navigation.
