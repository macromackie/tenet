/** Verifies 100% byte-for-byte parity with the committed `docs/reference/cli.{json,md}` files. */
import { strict as assert } from 'node:assert';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { env } from 'node:process';
import { describe, it } from 'node:test';
import { Schema } from 'effect';
import { ALL_COMMANDS, FLAGS } from 'tenet/cli';
import { renderReferenceJson, renderReferenceMarkdown } from './reference/index.mts';

const REFERENCE_DIR = resolve(import.meta.dirname, '../../docs/reference');
const JSON_PATH = resolve(REFERENCE_DIR, 'cli.json');
const MARKDOWN_PATH = resolve(REFERENCE_DIR, 'cli.md');
const ArgumentItem = Schema.Struct({ help: Schema.String, many: Schema.Boolean, name: Schema.String, required: Schema.Boolean });
const ExampleItem = Schema.Struct({ command: Schema.String, why: Schema.String });
const ExitCodeItem = Schema.Struct({ code: Schema.Int, meaning: Schema.String });
const FlagItem = Schema.Struct({ help: Schema.String, kind: Schema.String, name: Schema.String, usage: Schema.String });
const ArgumentItems = Schema.Array(ArgumentItem);
const ExampleItems = Schema.Array(ExampleItem);

const CommandItem = Schema.Struct({
  arguments: ArgumentItems,
  examples: ExampleItems,
  name: Schema.String,
  summary: Schema.String,
  usage: Schema.String,
  who_works: Schema.String,
});

const CommandItems = Schema.Array(CommandItem);
const ExitCodeItems = Schema.Array(ExitCodeItem);
const FlagItems = Schema.Array(FlagItem);

const ReferenceShape = Schema.Struct({
  commands: CommandItems,
  exit_codes: ExitCodeItems,
  flags: FlagItems,
  guide: Schema.String,
  schema: Schema.String,
});

const decodeReference = Schema.decodeUnknownPromise(ReferenceShape, { onExcessProperty: 'error' });

const SHOULD_BLESS = env['TENET_BLESS'] === '1';

async function checkJsonReferenceMatchesCommitted(): Promise<void> {
  const rendered = renderReferenceJson();

  if (SHOULD_BLESS) {
    await writeFile(JSON_PATH, rendered, 'utf-8');

    return;
  }

  const committed = await readFile(JSON_PATH, 'utf-8');

  assert.equal(rendered, committed);
}

async function checkMarkdownReferenceMatchesCommitted(): Promise<void> {
  const rendered = renderReferenceMarkdown();

  if (SHOULD_BLESS) {
    await writeFile(MARKDOWN_PATH, rendered, 'utf-8');

    return;
  }

  const committed = await readFile(MARKDOWN_PATH, 'utf-8');

  assert.equal(rendered, committed);
}

async function checkReferenceListsModelCommandsAndFlags(): Promise<void> {
  const rawJson = renderReferenceJson();
  const parsed: unknown = JSON.parse(rawJson);
  const reference = await decodeReference(parsed);
  const commandNames = reference.commands.map((item) => item.name);
  const flagNames = reference.flags.map((item) => item.name);
  const expectedCommands = ALL_COMMANDS.map((spec) => spec.name);
  const expectedFlags = FLAGS.map((flag) => flag.name);

  assert.deepEqual(commandNames, expectedCommands);
  assert.deepEqual(flagNames, expectedFlags);
}

void describe('cli published reference parity', () => {
  void it('matches docs/reference/cli.json byte-for-byte', async () => {
    await checkJsonReferenceMatchesCommitted();
  });

  void it('matches docs/reference/cli.md byte-for-byte', async () => {
    await checkMarkdownReferenceMatchesCommitted();
  });

  void it('lists every command and flag from the single command model', async () => {
    await checkReferenceListsModelCommandsAndFlags();
  });
});
