# Tenet documentation

Run `mise run build` and `mise run web` from the repository root. The web build runs the mail provider example in a disposable Git repository with the standalone candidate. It needs no provider credentials. The eight pages and three assets go to `workspaces/web/dist/`.

Serve that directory with a static host that resolves directory indexes. The homepage works without JavaScript. Only its playback controls use the browser bundle.

After building, run `mise exec -- bun --no-env-file test workspaces/web/test`. The suite checks the four commands against executable help, validates reports against the published schemas and compares the generated pages with a new run. See the [documentation contract](.contracts/documentation/CONTRACT.md).
