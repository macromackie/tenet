# Tenet documentation

Run `mise run build` and `mise run web` from the repository root. The web build runs `--version`, `status`, and `sync` against the standalone binary in a disposable Git repository, and runs the walkthrough's `check` and `ask` examples in-process through `@tenet/core`'s CLI entrypoint with an injected scripted `ReviewProviderService` stream (so the static site builds deterministically without any offline or zero-budget mode in the `tenet` binary). The eight pages and three assets go to `workspaces/web/dist/`.

Serve that directory with a static host that resolves directory indexes. The homepage works without JavaScript. Only its playback controls use the browser bundle.

After building, run `mise exec -- bun --no-env-file test workspaces/web/test`. The suite checks the four commands against executable help, validates reports against the published schemas and compares the generated pages with a new run. See the [documentation contract](.contracts/documentation/CONTRACT.md).
