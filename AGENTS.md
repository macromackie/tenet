# Working on Tenet

Read [what Tenet is and why](.context/index.md) first. The code follows those pages. When you change what Tenet does, change every
place that describes it in the same commit: those pages, the [README](README.md), the [skills](skills) and the [website](workspaces/web/site).

- Run `bun install --frozen-lockfile` at the repository root. Then run `bun run check` for types, lint, format and tests.
  The automated tests use scripted providers. They cannot clear a change. `bun fmt` fixes formatting.
- Tenet requires `OPENROUTER_API_KEY` and live access to OpenRouter. Only `--help` and `--version` work without them.
  An unavailable reviewer leaves the review unfinished. Never substitute a local verdict.
- What people run is `bin/tenet`, compiled ahead of time by `bun run build`. The tests are compiled the same way. A compiled program
  reads only the files that were built into it, so import a file of ours with `with { type: "text" }`.
- Run one test file while you work: `bun test workspaces/cli/test/check.test.ts`.
- The rules are in [`.contracts`](.contracts). `bun run tenet rules <path>` prints the ones that govern a file.
- Before landing a change, run `bun run tenet`, which is the code as you just changed it and needs no build. Fix what it finds, or
  say why it is fine with `bun run tenet reply "<words>"`.
- After changing a prompt, a model or what a reviewer is shown, run the [evals](workspaces/evals/README.md) and update their numbers. They
  call paid models, so they never run in CI. Keep saved runs in `workspaces/evals/results/`. Bun skips tests in those copies.
- To release, raise the version in `package.json`, `README.md` and `workspaces/web/site/start.html`, and land it here. Then put the same files on main of the public repository, where
  [the release steps](.github/actions/release/action.yml) build and test each file on its own kind of machine and publish them:

      git fetch https://github.com/macromackie/tenet main
      git push https://github.com/macromackie/tenet $(git commit-tree origin/main^{tree} -p FETCH_HEAD -m "Tenet $(jq -r .version package.json)"):main

  Everything in this repository becomes public that way, so it never names a private repository or shows its code.
- Run `bun run site` to build [the website](.context/website.md) in `workspaces/web/dist`. Changes to the site and shared UI deploy from main. Keep the recorded review in `workspaces/web/site/start.html` in sync with real runs.
- Tenet should shrink as often as it grows. When an answer is wrong, narrow the contract first, then the prompt, then the model, and
  write code last.
