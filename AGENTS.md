# Working on Tenet

Read [what Tenet is and why](.context/index.md) first. The code follows those pages. When you change what Tenet does, change every
place that describes it in the same commit: those pages, the [README](README.md), the [skills](skills) and the [website](web/site).

- `bun install`, then `bun run check` for types, lint, format and tests. `bun fmt` fixes formatting. Nothing here needs a key or the
  network. Every tool is Bun's own, so a new one needs a reason.
- What people run is `bin/tenet`, compiled ahead of time by `bun run build`. The tests are compiled the same way. A compiled program
  reads only the files that were built into it, so import a file of ours with `with { type: "text" }`.
- Run one test file while you work: `bun test test/check.test.ts`.
- The rules are in [`.contracts`](.contracts). `bun src/cli.ts rules <path>` prints the ones that govern a file.
- Before landing a change, run `bun src/cli.ts`, which is the code as you just changed it and needs no build. Fix what it finds, or
  say why it is fine with `bun src/cli.ts reply "<words>"`.
- After changing a prompt, a model or what a reviewer is shown, run the [evals](evals/README.md) and update their numbers. They
  call paid models, so they never run in CI.
- To release, raise the version in `package.json`, `README.md` and `web/site/start.html`, and land it here. Then put the same files on main of the public repository, where
  [the release steps](.github/actions/release/action.yml) build and test each file on its own kind of machine and publish them:

      git fetch https://github.com/macromackie/tenet main
      git push https://github.com/macromackie/tenet $(git commit-tree origin/main^{tree} -p FETCH_HEAD -m "Tenet $(jq -r .version package.json)"):main

  Everything in this repository becomes public that way, so it never names a private repository or shows its code.
- The website is plain files in [`web/site`](web/site). It goes live when they change on main. The
  example on the home page is the output of real runs, so record it again when that output changes.
- Tenet should shrink as often as it grows. When an answer is wrong, narrow the contract first, then the prompt, then the model, and
  write code last.
