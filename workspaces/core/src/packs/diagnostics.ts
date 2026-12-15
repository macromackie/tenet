import { Option, Schema } from "effect";
import type * as C from "../contracts/index.ts";

export const Text = Schema.String.check(Schema.makeFilter((value) => value.trim().length > 0));
export const Position = Schema.Int.check(Schema.isGreaterThan(0));

export type Adapter = {
  argv(paths: string[], config: string | null): C.Argv;
  parse(out: C.Output, report: Diagnostics): void;
};

export class Diagnostics {
  readonly failures: C.Defect[] = [];
  readonly owners = new Map<number, string>();
  gap: string | null = null;

  constructor(readonly tool: C.Tool) {}

  malformed() {
    this.gap ??= "Malformed " + this.tool + " diagnostic";
  }

  read<A>(schema: Schema.ConstraintDecoder<A>, value: unknown) {
    const result = Schema.decodeUnknownOption(schema)(value);
    if (Option.isNone(result)) return this.malformed();
    return result.value;
  }

  add(
    path: string | undefined,
    line: number,
    column: number,
    code: string | undefined,
    message: string | undefined,
    severity: C.Defect["severity"] = "error",
  ) {
    if (!Schema.is(Text)(path) || !Schema.is(Text)(code) || !Schema.is(Text)(message))
      return this.malformed();
    if (!Schema.is(Position)(line) || !Schema.is(Position)(column)) return this.malformed();
    this.failures.push({
      path,
      line,
      column,
      code,
      severity,
      message,
      observed: message,
      anchor: code + ": " + message,
      expected: "Pass " + this.tool + " checks.",
      consequence: "The package does not meet its adopted " + this.tool + " standard.",
      guidance: "Resolve " + code + " at the reported location and rerun " + this.tool + ".",
    });
  }

  lines(output: string, parse: (line: string) => void) {
    for (const line of output.split(/\r?\n/u)) if (line.trim()) parse(line);
  }

  different(output: string, suffix: RegExp) {
    this.lines(output, (path) => {
      if (!suffix.test(path) || /^(?:error|warning):/iu.test(path)) return this.malformed();
      this.add(path, 1, 1, this.tool, "Formatting differs in " + path);
    });
  }
}
