# Tenet documentation

Build and test from the repository root.

```sh
mise run build
mise run web
mise exec -- bun --no-env-file test workspaces/web/test
```

The build writes eight pages and three assets to `workspaces/web/dist/`. Serve that directory with a static host that resolves directory indexes. The homepage shows the full transcript without JavaScript or when the reader prefers reduced motion.

## Where the examples come from

The build creates a disposable Git repository for the mail provider example. It checks the standalone version, previews and applies adoption, then runs `status` before and after the edit.

For `check` and `ask`, the walkthrough runs the core CLI in process with scripted model responses. It verifies the finding, gap, follow-up, fix, replay and reply against saved reports. The published limits come from the CLI defaults. The scripted walkthrough has its own test limits.

Tests compare the [reference](src/reference.ts) with executable help, validate JSON against the [published schemas](../core/schemas) and compare the generated pages with a new run. They also check that the standalone binary rejects missing credentials. Real reviews require `OPENROUTER_API_KEY` and positive limits.

See the [documentation contract](.contracts/documentation/CONTRACT.md).
