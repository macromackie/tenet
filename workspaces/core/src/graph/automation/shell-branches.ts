import { Schema } from "effect";

export const Branch = Schema.Struct({
  id: Schema.String,
  arm: Schema.Number,
  selector: Schema.String,
  patterns: Schema.Array(Schema.Array(Schema.String)),
});
export type Branch = typeof Branch.Type;
export type Frame = { cwd: string; vars: Map<string, string> };
type Block = {
  entry: Frame;
  branch: Branch;
  reading: boolean;
  labels: string[];
};

function copy(frame: Frame): Frame {
  return { cwd: frame.cwd, vars: new Map(frame.vars) };
}

export class Branches {
  private serial = 0;
  constructor(private source: string) {}
  private readonly stack: Block[] = [];

  private begin(frame: Frame, selector: string) {
    const branch = {
      id: this.source + "/" + String(++this.serial),
      arm: 0,
      selector,
      patterns: [],
    };
    const labels: string[] = [];
    this.stack.push({ entry: copy(frame), branch, reading: !!selector, labels });
    return labels;
  }

  private arm(block: Block, frame: Frame) {
    Object.assign(frame, copy(block.entry));
    const { arm, patterns } = block.branch;
    block.branch = { ...block.branch, arm: arm + 1, patterns: [...patterns, block.labels] };
    block.labels = [];
    block.reading = false;
  }

  private control(args: string[], frame: Frame) {
    const top = this.stack.at(-1);
    const op = args[0];
    if (op === "fi" || op === "esac") {
      const finished = this.stack.pop();
      if (finished) Object.assign(frame, finished.entry);
      return true;
    }
    return this.label(args, frame, top);
  }

  private label(args: string[], frame: Frame, top?: Block) {
    const op = args[0];
    if (top?.reading) {
      if (op === ")") this.arm(top, frame);
      else if (op && op !== "(") top.labels.push(op);
      return true;
    }
    if (op === "case") {
      const labels = this.begin(frame, args[1] ?? "$");
      labels.push(...args.slice(3));
      return true;
    }
    if (op === ";;" && top) {
      top.reading = true;
      return true;
    }
    return false;
  }

  private conditional(frame: Frame, args: string[]) {
    this.begin(frame, "");
    const block = this.stack.at(-1);
    const match = /^if (?:test|\[|\[\[) (\$\{?\w+\}?|[\w.:-]+) ==? ([\w.:-]+)(?: \]+)?$/u.exec(
      args.join(" "),
    );
    if (!block || !match?.[1] || !match[2]) return;
    block.branch = { ...block.branch, selector: match[1] };
    block.labels = [match[2]];
    this.arm(block, frame);
  }

  consume(args: string[], frame: Frame) {
    if (this.control(args, frame)) return true;
    const top = this.stack.at(-1);
    const op = args[0];
    if (top && (op === "else" || op === "elif")) {
      top.labels = ["*"];
      if (op === "elif") top.branch = { ...top.branch, selector: "" };
      this.arm(top, frame);
    }
    if (op === "then" || op === "else") {
      args.shift();
      if (this.control(args, frame)) return true;
    }
    return this.condition(args, frame);
  }

  private condition(args: string[], frame: Frame) {
    if (args[0] === "if") this.conditional(frame, args);
    if (args[0] === "if" || args[0] === "elif") args.shift();
    return !args.length;
  }

  annotate(command: { branches?: readonly Branch[]; suppressed: boolean }, condition: boolean) {
    if (this.stack.length) command.branches = this.current();
    if (condition) command.suppressed = true;
  }
  private current() {
    return this.stack.map(({ branch }) => branch);
  }
}

export function assignments(args: string[]) {
  const env: Record<string, string> = {};
  for (const word of args) {
    const pair = /^([A-Za-z_]\w*)=([\w.:/-]+)$/u.exec(word);
    if (!pair?.[1] || !pair[2]) break;
    env[pair[1]] = pair[2];
  }
  return env;
}
