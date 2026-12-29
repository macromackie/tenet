const tabs = document.querySelector("ui-tabs");
const play = tabs.querySelector("ui-button");
const button = play.querySelector("button");
const progress = tabs.querySelector(".progress");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const promptDelay = 1500;
const enterDelay = 3000;
const cursorDelay = 250;
const loadingTime = 1700;
const spinner = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
const lineDelay = 90;
const readingTime = 15000;
const steps = Array.from(tabs.querySelectorAll("ui-tabs-panel"), (panel) => {
  const command = panel.querySelector("kbd");
  const text = command.textContent;
  const lines = panel.querySelectorAll(":scope > div");
  const typing = Math.min(4800, text.length * 147);
  const enter = promptDelay + typing + enterDelay;
  const output = enter + cursorDelay + loadingTime;
  const duration = output + (lines.length - 1) * lineDelay + readingTime;
  return { value: panel.getAttribute("value"), command, text, lines, typing, enter, output, duration };
});

let current = 0;
let elapsed = 0;
let previous = 0;
let frame;
let cursor;
let playing = !reducedMotion.matches;
let inView = false;

function paint() {
  const { command, text, lines, typing, enter, output, duration } = steps[current];
  const typed = Math.max(0, elapsed - promptDelay);
  if (typed < typing) command.dataset.typed = text.slice(0, Math.floor((typed / typing) * text.length));
  else delete command.dataset.typed;

  const prompt = command.parentElement;
  let row;
  if (typed >= typing) row = command;
  if (elapsed >= enter) row = prompt;
  lines.forEach((line, i) => {
    const printed = elapsed >= output + i * lineDelay;
    line.style.opacity = printed ? "1" : "0";
    if (printed) row = line;
  });
  if (cursor !== row) {
    cursor?.classList.remove("cursor");
    cursor?.removeAttribute("data-spinner");
    row?.classList.add("cursor");
    cursor = row;
  }
  const waiting = elapsed - enter - cursorDelay;
  if (row === prompt && waiting >= 0) {
    const index = reducedMotion.matches ? 0 : Math.floor(waiting / 85) % spinner.length;
    prompt.dataset.spinner = spinner[index];
  }
  progress.style.transform = `scaleX(${elapsed / duration})`;
}

function tick(now) {
  elapsed += Math.max(0, Math.min(now - previous, 100));
  previous = now;
  if (elapsed >= steps[current].duration) {
    if (current === steps.length - 1) return show(current);
    current++;
    tabs.value = steps[current].value;
    elapsed = 0;
  }
  paint();
  frame = requestAnimationFrame(tick);
}

function syncPlayback() {
  if (!playing || !inView || document.getSelection()?.type === "Range") {
    cancelAnimationFrame(frame);
    frame = undefined;
  } else if (frame === undefined) {
    previous = performance.now();
    tick(previous);
  }
}

function show(index) {
  playing = false;
  syncPlayback();
  current = index;
  elapsed = steps[current].duration;
  paint();
  button.ariaLabel = current === steps.length - 1 ? "Replay" : "Play";
}

play.addEventListener("action", () => {
  playing = !playing;
  if (playing && elapsed >= steps[current].duration) {
    if (current === steps.length - 1) current = 0;
    tabs.value = steps[current].value;
    elapsed = 0;
  }
  button.ariaLabel = playing ? "Pause" : "Play";
  syncPlayback();
});

if (playing) {
  button.ariaLabel = "Pause";
  paint();
}
const visible = new IntersectionObserver(
  ([entry]) => {
    inView = entry.isIntersecting;
    syncPlayback();
  },
  { rootMargin: `-${document.querySelector("header").offsetHeight}px 0px 0px` },
);
visible.observe(tabs.querySelector(".bar"));
document.addEventListener("selectionchange", syncPlayback);
reducedMotion.addEventListener("change", () => show(current));
tabs.addEventListener("focusin", (event) => {
  if (event.target.matches('[role="tab"], [role="tabpanel"]:focus-visible')) show(current);
});
tabs.addEventListener("valuechange", ({ detail }) => {
  if (detail.reason !== "imperative") show(steps.findIndex((step) => step.value === detail.value));
});
