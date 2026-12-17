import type { Snapshot, Digest } from "../snapshot/index.ts";
import type { Diagnostic } from "./receipt.ts";
export type Output = { stdout: string; stderr: string } & (
  | { code: number }
  | { code: null; timeout: string }
);
export type Failure = Omit<Diagnostic, "location" | "subject"> & {
  severity: "warning" | "error";
  path: string;
  line: number;
  column: number;
  owner: string | undefined;
};
import { Option, Schema } from "effect";
import type * as C from "../contracts/index.ts";

export const Text = Schema.String.check(Schema.makeFilter((value) => value.trim().length > 0));
export const Position = Schema.Int.check(Schema.isGreaterThan(0));

export type Adapter = {
  argv(paths: string[], config: string | null): C.Argv;
  parse(input: { out: Output; report: Diagnostics }): void;
};

type DiagnosticInput = {
  path: string | undefined;
  line: number;
  column: number;
  code: string | undefined;
  message: string | undefined;
  severity?: Failure["severity"];
  owner?: string;
};
export class Diagnostics {
  readonly failures: Failure[] = [];
  checked: number | undefined;
  readonly packages = new Set<string>();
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

  add({ path, line, column, code, message, severity = "error", owner }: DiagnosticInput) {
    if (!Schema.is(Text)(path) || !Schema.is(Text)(code) || !Schema.is(Text)(message))
      return this.malformed();
    if (!Schema.is(Position)(line) || !Schema.is(Position)(column)) return this.malformed();
    this.failures.push({
      severity,
      path,
      line,
      column,
      code,
      owner,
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
      this.add({
        path,
        line: 1,
        column: 1,
        code: this.tool,
        message: "Formatting differs in " + path,
      });
    });
  }
}

export type Invocation = {
  snapshot: Snapshot;
  argv: C.Argv;
  cwd: string;
  files: readonly string[];
  checker: Digest | null;
  count: number;
  sources?: readonly string[];
  exclusions?: readonly { path: string; pattern: string; config: string }[];
};
