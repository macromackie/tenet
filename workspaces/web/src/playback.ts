function element(selector: string) {
  const node = document.querySelector(selector);
  return node instanceof HTMLElement ? node : null;
}

const steps = Array.from(document.querySelectorAll(".demo li"), (line) => ({
  note: line.querySelector("p")?.textContent ?? "",
  command: line.querySelector("code")?.textContent ?? "",
  output: line.querySelector("pre")?.textContent ?? "",
}));
const play = element("#play");
const prev = element("#prev");
const next = element("#next");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const duration = 4600;
let index = 0;
let elapsed = 0;
let running = true;
let start = 0;
let frame = 0;

function show(selector: string, value: string) {
  const node = element(selector);
  if (node && node.textContent !== value) node.textContent = value;
}

function paint() {
  const step = steps[index];
  if (!step) return;
  const chars = Math.floor(elapsed / 35);
  const lines = elapsed - step.command.length * 35;
  show("#screen p", step.note);
  show("#screen code", step.command.slice(0, chars));
  show(
    "#screen pre",
    step.output
      .split("\n")
      .slice(0, Math.max(0, 1 + Math.floor(lines / 210)))
      .join("\n"),
  );
  show("#position", `${index + 1} / ${steps.length}`);
  prev?.setAttribute("aria-disabled", String(index === 0));
  next?.setAttribute("aria-disabled", String(index === steps.length - 1));
  show("#play", running ? "Pause" : label());
}

function label() {
  if (elapsed < duration) return "Resume";
  return index === steps.length - 1 ? "Replay" : "Play";
}

function tick(now: number) {
  elapsed = Math.min(duration, Math.max(0, now - start));
  if (elapsed === duration) {
    if (index === steps.length - 1) running = false;
    else {
      start = now;
      elapsed = 0;
      index++;
    }
  }
  paint();
  if (running) frame = requestAnimationFrame(tick);
}

function jump(i: number) {
  if (i < 0 || i >= steps.length) return;
  cancelAnimationFrame(frame);
  running = false;
  elapsed = duration;
  index = i;
  paint();
}

function update() {
  cancelAnimationFrame(frame);
  if (motion.matches) return;
  if (running) {
    if (elapsed === duration) {
      if (index === steps.length - 1) index = 0;
      elapsed = 0;
    }
    start = performance.now() - elapsed;
    frame = requestAnimationFrame(tick);
  }
  paint();
}

function enhance() {
  const player = element("#player");
  const transcript = element(".demo details");
  if (!steps.length || !player || !transcript || !prev || !next || !play) return;
  prev.onclick = () => jump(index - 1);
  next.onclick = () => jump(index + 1);
  play.onclick = () => {
    running = !running;
    update();
  };
  player.onkeydown = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    jump(index + (event.key === "ArrowLeft" ? -1 : 1));
  };
  const applyMotion = () => {
    if (motion.matches) {
      transcript.setAttribute("open", "");
      if (player.contains(document.activeElement)) element(".demo summary")?.focus();
    } else transcript.removeAttribute("open");
    player.hidden = motion.matches;
    update();
  };
  motion.onchange = applyMotion;
  applyMotion();
}

enhance();

export {};
