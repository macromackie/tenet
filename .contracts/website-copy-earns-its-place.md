---
applies: workspaces/web/{build.ts,site/**/*.html}
---

# Every line of website copy helps the reader

For each new or changed passage, try deleting it. What would a reader on this page
lose about what Tenet does, what to do next or how to interpret the result?

Flag a passage only when you can quote it and show why the page works just as well
without it. Cut captions that narrate visible output, counts that change no decision
and platform requirements beside a single install command. Keep platform support
in the README unless the reader has to choose between commands here.

Check both examples on the home page. The command tabs identify the terminal.
The filename identifies the contract. Leave headings and guide links off both
examples. Readers can reach the guide through Docs.

## Why

Extra commentary pushes the command or result people came for out of view.

## Bad

The installer detects the platform. Everyone runs the same command.

    <h2>Install</h2>
    <p>Requires Linux on x86 or ARM.</p>
    <pre>mise use -g github:macromackie/tenet</pre>

The caption adds a count to an example about fixing one issue.

    <pre>1 open issue</pre>
    <p>Several reviewers spotted the same problem. Tenet grouped it into one issue.</p>

The home page adds a heading and a guide link above the command tabs.

    <h2>Review a diff</h2>
    <a href="/start#review">Full review</a>
    <ui-tabs-list>…</ui-tabs-list>

The heading repeats the filename and the link leads back to the guide.

    <h2>Example contract</h2>
    <a href="/contracts">Write your own</a>
    <div class="filename">.contracts/only-the-queue-retries.md</div>

## Good

The filename tells readers where the rule goes.

    <div class="filename">.contracts/only-the-queue-retries.md</div>

This detail changes the command.

    <p>Omit <code>-g</code> to install for this repository only.</p>

## Exceptions

- Keep recorded output intact. Judge the prose around it.
- Keep accessible labels, primary navigation, recovery links on error pages and the agent setup link.
- Keep instructions a reader needs when landing directly on a guide page.
- Leave wording preferences alone when the reader still needs the information.
