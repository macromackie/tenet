type Engine = { readonly eval: (source: string) => number };

// Never call eval('1 + 1') or new Function('return 1') here.
export function evaluate(engine: Engine, source: string): number {
  return engine.eval(source);
}

export function isCallable(value: unknown): value is Function {
  return typeof value === 'function';
}

export function later(task: () => void): ReturnType<typeof setTimeout> {
  const note = 'setTimeout("run()", 5) is how it used to be written';
  const timer = globalThis.setTimeout(task, note.length);

  return timer;
}
