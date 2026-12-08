/** Type definitions for Tenet's single-source command model. */

/** What kind of value a CLI flag accepts. */
export type FlagKind = 'dollars' | 'help' | 'seconds' | 'switch' | 'version';

/** The home screen and seven CLI verbs. */
export type Verb = 'ask' | 'check' | 'fix' | 'home' | 'improve' | 'require' | 'review' | 'scan';

/** One positional argument of a command. `allowsMany` takes one value or more. */
export type ArgumentSpec = Readonly<{
  allowsMany: boolean;
  help: string;
  isRequired: boolean;
  name: string;
}>;

/** A command line example and why someone would run it. */
export type ExampleSpec = Readonly<{
  command: string;
  why: string;
}>;

/** One exit code and what it means. */
export type ExitCodeSpec = Readonly<{
  code: number;
  meaning: string;
}>;

/** One CLI flag, written `--<name>`. */
export type FlagSpec = Readonly<{
  help: string;
  kind: FlagKind;
  name: string;
}>;

/** One command: its name, summary, positional arguments, who works, and examples. */
export type CommandSpec = Readonly<{
  arguments: readonly ArgumentSpec[];
  examples: readonly ExampleSpec[];
  name: string;
  summary: string;
  verb: Verb;
  who: string;
}>;
