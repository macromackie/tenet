/** Renders the canonical `tenet.cli/1` JSON reference from the command model. */
import {
  ALL_COMMANDS,
  type CommandSpec,
  EXIT_CODES,
  FLAGS,
  GUIDE,
  renderCommandUsage,
  renderFlagUsage,
} from 'tenet/cli';

const JSON_INDENT = 2;

type RenderCommandJsonInput = Readonly<{ spec: CommandSpec }>;

function renderCommandJson({ spec }: RenderCommandJsonInput): Readonly<Record<string, unknown>> {
  const argumentItems = spec.arguments.map((argument) => ({
    help: argument.help,
    many: argument.allowsMany,
    name: argument.name,
    required: argument.isRequired,
  }));

  const exampleItems = spec.examples.map((example) => ({
    command: example.command,
    why: example.why,
  }));

  return {
    arguments: argumentItems,
    examples: exampleItems,
    name: spec.name,
    summary: spec.summary,
    usage: renderCommandUsage({ spec }),
    who_works: spec.who,
  };
}

/** Renders the canonical `tenet.cli/1` JSON reference with sorted keys and a trailing newline. */
export function renderReferenceJson(): string {
  const commands = ALL_COMMANDS.map((spec) => renderCommandJson({ spec }));
  const exitCodes = EXIT_CODES.map((exit) => ({ code: exit.code, meaning: exit.meaning }));

  const flags = FLAGS.map((flag) => ({
    help: flag.help,
    kind: flag.kind,
    name: flag.name,
    usage: renderFlagUsage({ flag }),
  }));

  const document = {
    commands,
    exit_codes: exitCodes,
    flags,
    guide: GUIDE,
    schema: 'tenet.cli/1',
  };

  return `${JSON.stringify(document, undefined, JSON_INDENT)}\n`;
}
