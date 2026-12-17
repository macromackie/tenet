import { Effect } from "effect";
import type { Scene } from "./walkthrough/index.ts";
import { escape } from "./render.ts";

export const renderTerminal: (scenes: readonly Scene[]) => Effect.Effect<string> = (scenes) => {
  return Effect.sync(() => {
    const transcript = scenes
      .map(
        ({ note, command, output }) => `<li>
    <p>${escape(note)}</p>
    <code>${escape(command)}</code>
    <pre>${escape(output)}</pre>
  </li>`,
      )
      .join("");
    return `<section class="demo" aria-label="Mail provider walkthrough">
    <div id="player" hidden>
      <div class="terminal">
        <div class="bar"><span>~/mailer · illustrative timing</span><span id="position"></span></div>
        <div id="screen" aria-hidden="true"><p></p><code></code><pre></pre></div>
      </div>
      <div class="controls">
        <button id="prev" aria-label="Previous step">←</button>
        <button id="play">Pause</button>
        <button id="next" aria-label="Next step">→</button>
      </div>
    </div>
    <details open><summary>Transcript</summary><ol class="terminal">${transcript}</ol></details>
  </section>`;
  }).pipe(Effect.withSpan("tenet.web.renderTerminal"));
};
