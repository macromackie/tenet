---
type: concept
title: Website and UI
description: What the guide shows, where the UI lives and how to preview changes.
---

# Website and UI

Keep the [home page](../workspaces/web/site/index.html) as compact as a README. Use one column,
a small wordmark and plain links. On every page, [cut text the reader can do without](../.contracts/website-copy-earns-its-place.md).
Let the example show what happened.

Follow the install command with the terminal and a separate [Markdown file](../workspaces/web/site/only-the-queue-retries.md).
The command tabs and filename identify the examples. Leave out section headings and extra guide links.
Keep text selectable on the home page. Reserve copy buttons for the guide. Highlight the same file
on both pages at build time.

Play the [review and reply](../workspaces/web/site/start.html#review), then the
[contract evaluation](../workspaces/web/site/contracts.html#try). Label the tabs `tenet`, `reply` and `eval`.
Wait 1.5 seconds at the empty prompt. Type the full command, then let the cursor blink for 3 seconds
before Enter. Move the cursor to the next line. Show a spinner and a few words about what
Tenet is doing for about two seconds. This represents the time the CLI waits silently.
Replace the spinner with the result, keep the cursor below it and leave it on screen for 15 seconds.

Use light terminal text, a faint progress line and icons with accessible names for playback.
Picking a tab shows its result immediately. With reduced motion, wait for the reader to start playback.
Hold the current frame while readers select text or scroll the controls out of view.
Resume where they left off unless they paused or picked a tab.
Quote real runs. Mark cuts within a sentence and refresh excerpts when the output changes.

Link the install command’s setup shortcut to the first step after installation. A reader who follows
it needs the key and contracts before the agent can run a review. Keep both steps in Get started
and explain what leaves the machine in Commands.

Keep the header in the same place across pages. Reserve space for the terminal and copy buttons
before JavaScript loads. Preload both fonts to avoid rewrapping text on navigation.
Cache only the exact versioned files in each build. A wildcard can cache a missing file during rollout.

Give people one [setup block](../workspaces/web/site/start.html#agent) to copy into their agent’s
instructions. Keep it consistent with [the review loop](flows.md#finish-a-change).
Explain how to finish as clearly as how to start.

## Where things live

- [Design](../workspaces/design/ui) owns the theme, fonts and code blocks. Use UI SDK for interactive
  controls. Keep its imports here. Use plain links for navigation.
- [Web](../workspaces/web) owns page content, layout and public assets. The build adds the same
  navigation to every page. Examples and instructions should remain readable without JavaScript.
- [The run viewer](../workspaces/cli/src/page.html) owns the timeline and agent details.
  The executable embeds the theme and page. Opening a trace needs no website assets.

## Preview

Use the Bun version in [mise.toml](../mise.toml) and Node.js for Wrangler. From the repository root, run

```sh
bun install --frozen-lockfile
bun run site
bunx wrangler@4.173.1 dev --config workspaces/web/wrangler.jsonc
```

Open the address Wrangler prints. Check the example, agent setup and copy buttons with a keyboard
and on a narrow screen. For theme changes, run `bun run build`, then `bin/tenet serve` with OpenRouter
access. Check the run viewer in light and dark mode.
