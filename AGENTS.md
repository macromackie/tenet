# Working on Tenet

Read [what Tenet is and why](.context/index.md) first. The code follows those pages. When you change what Tenet does, change every
place that describes it in the same commit: those pages, the [README](README.md), the [skills](skills) and the [website](workspaces/web/site).

- Run `bun install --frozen-lockfile` at the repository root. While editing, run focused tests such as
  `bun test workspaces/cli/test/check.test.ts`. Use `bun fmt` to fix formatting.
- Tenet requires `OPENROUTER_API_KEY` and live access to OpenRouter. Only `--help` and `--version` work without them.
  An unavailable reviewer leaves the review unfinished. Never substitute a local verdict.
- What people run is `bin/tenet`, compiled ahead of time by `bun run build`. The tests are compiled the same way. A compiled program
  reads only the files that were built into it, so import a file of ours with `with { type: "text" }`.
- Follow the [review skill](skills/tenet/SKILL.md). Use `bun run tenet` for every Tenet command here,
  including `bun run tenet rules <path>` and `bun run tenet reply "<issue and reason>"`. This runs your edits without a build.
- Before landing, run `bun run verify` without arguments. It runs `bun run tenet` on the whole diff alongside
  `bun run check` for types, lint, format and tests. Read both results. The tests use scripted providers.
  A live `bun run tenet reply` that clears the whole diff alongside `bun run check` also counts.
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
