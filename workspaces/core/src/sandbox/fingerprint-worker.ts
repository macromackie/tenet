import { scan, type Input, type Part } from "./fingerprint-tree.ts";

export type Request = {
  input: Input;
  paths: string[];
  cursor: Int32Array<SharedArrayBuffer>;
};
export type Reply =
  | { results: [number, Part][]; startedMs: number; endedMs: number; elapsedMs: number }
  | { invalid: string }
  | { failure: string };

async function run({ input, paths, cursor }: Request): Promise<Reply> {
  const startedMs = Date.now();
  const start = performance.now();
  const cancelled = () => Atomics.load(cursor, 1) !== 0;
  const results: [number, Part][] = [];
  while (true) {
    if (cancelled()) return { invalid: "Fingerprint cancelled" };
    const index = Atomics.sub(cursor, 0, 1) - 1;
    const path = paths[index];
    if (path === undefined)
      return {
        results,
        startedMs,
        endedMs: Date.now(),
        elapsedMs: Math.round(performance.now() - start),
      };
    const part = await scan(input, path, cancelled);
    if (typeof part === "string") return { invalid: part };
    results.push([index, part]);
  }
}

function reply(message: Reply) {
  const transfer = [];
  if ("results" in message) {
    for (const [, part] of message.results)
      if (part.stamps instanceof BigInt64Array) transfer.push(part.stamps.buffer);
  }
  postMessage(message, transfer);
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  void run(data).then(reply, (cause: unknown) => reply({ failure: String(cause) }));
};
