// Adds what needs a script: a copy button on every box of code, and tabs that play the example on the home page. The page holds
// the whole example as text, one step after the other, which is what people see without this script.
const KEY_MS = 70;
const LINE_MS = 130;
const READ_MS = 9000;
const COPY = `<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>`;
const COPIED = `<path d="m4 12 5 5L20 6"/>`;

// Browsers give the clipboard only to pages that came over a safe connection.
if (navigator.clipboard) for (const code of document.querySelectorAll("pre > code")) addCopyButton(code);

const example = document.querySelector(".example");
if (example) playExample();

function addCopyButton(code) {
  const button = document.createElement("button");
  const show = (label, icon) => {
    button.ariaLabel = label;
    button.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${icon}</svg>`;
  };
  show("Copy", COPY);
  button.type = "button";
  button.onclick = async () => {
    await navigator.clipboard.writeText(code.textContent);
    show("Copied", COPIED);
    setTimeout(() => show("Copy", COPY), 2000);
  };
  code.after(button);
}

function playExample() {
  const play = document.getElementById("play");
  const progress = example.querySelector(".progress");
  const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");

  const steps = Array.from(example.querySelectorAll("[role=tab]"), (tab, index) => {
    const panel = document.getElementById(tab.getAttribute("aria-controls"));
    panel.role = "tabpanel";
    panel.tabIndex = 0;
    panel.setAttribute("aria-labelledby", tab.id);
    tab.onclick = () => jump(index);
    const command = panel.querySelector("kbd");
    const typed = command.textContent;
    const lines = [...panel.querySelectorAll(".out > span")];
    const typing = typed.length * KEY_MS;
    const printed = typing + lines.length * LINE_MS;
    return { tab, panel, command, typed, lines, typing, printed, length: printed + READ_MS };
  });

  let at = 0;
  let elapsed = 0;
  let running = false;
  let last = 0;
  let frame = 0;

  function paint() {
    for (const [index, { tab, panel }] of steps.entries()) {
      tab.ariaSelected = String(index === at);
      tab.tabIndex = index === at ? 0 : -1;
      panel.inert = index !== at;
    }
    const { panel, command, typed, lines, typing, printed, length } = steps[at];
    command.textContent = typed.slice(0, Math.floor(elapsed / KEY_MS));
    const shown = (elapsed - typing) / LINE_MS;
    for (const [index, line] of lines.entries()) line.style.visibility = index < shown ? "inherit" : "hidden";
    panel.classList.toggle("typing", elapsed < typing);
    panel.classList.toggle("pending", elapsed < printed);
    progress.style.transform = `scaleX(${elapsed / length})`;
    play.textContent = running ? "Pause" : "Play";
  }

  function tick(now) {
    // A page in the background gets no frames, and goes on where it was when someone comes back to it.
    elapsed += Math.min(now - last, 100);
    last = now;
    if (elapsed >= steps[at].length) {
      if (at === steps.length - 1) return jump(at);
      at += 1;
      elapsed = 0;
    }
    paint();
    frame = requestAnimationFrame(tick);
  }

  function run(on) {
    cancelAnimationFrame(frame);
    running = on;
    if (running) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
    paint();
  }

  /** Shows a whole step at once, and waits there. */
  function jump(to) {
    at = to;
    elapsed = steps[at].length;
    run(false);
  }

  play.onclick = () => {
    if (!running && elapsed >= steps[at].length) {
      at = (at + 1) % steps.length;
      elapsed = 0;
    }
    run(!running);
  };
  example.querySelector("[role=tablist]").onkeydown = (event) => {
    const end = steps.length - 1;
    const to = {
      ArrowLeft: at > 0 ? at - 1 : end,
      ArrowRight: at < end ? at + 1 : 0,
      Home: 0,
      End: end,
    }[event.key];
    if (to === undefined || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    jump(to);
    steps[at].tab.focus();
  };

  // People who asked for less motion get the tabs, with every step complete from the start.
  const applyMotion = () => {
    play.hidden = lessMotion.matches;
    if (lessMotion.matches) jump(at);
    else run(true);
  };
  lessMotion.onchange = applyMotion;
  example.querySelector(".bar").hidden = false;
  example.classList.add("tabbed");
  applyMotion();
}
