/**
 * The shared lib reads every valid TypeScript file: syntax that does not erase is read with
 * exact offsets, its runtime parts are code tokens and its types are blank, in `.ts` and `.tsx`.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { SourceError, readSource } from '../lib/index.mjs';

const scope = mkdtempSync(path.join(tmpdir(), 'typescript-read-'));

after(() => {
  rmSync(scope, { force: true, recursive: true });
});

/**
 * Each construct with its words in source order: `+word` must be a code token and `-word` a
 * blank one. Each word is the next token with that value, at the next offset of that word.
 */
const CONSTRUCTS = [
  { name: 'enum', text: 'export enum Color { Red = 1, Green = "g" }\n', words: '+export +enum +Color +{ +Red += +1 +, +Green += +"g" +}' },
  { name: 'const enum', text: 'const enum Flag { On }\n', words: '+const +enum +Flag +On' },
  { name: 'declare enum', text: 'declare enum Ambient { X }\n', words: '-declare -enum -Ambient -X' },
  {
    name: 'namespace with values',
    text: 'namespace Outer.Inner { export const value: number = 1; export interface Shape { a: string } }\n',
    words: '+namespace +Outer +. +Inner +{ +export +const +value -number += +1 -export -interface -Shape -string -} +}',
  },
  { name: 'type-only namespace', text: 'namespace Types { export type T = string; }\n', words: '-namespace -Types -{ -export -type -T -string -}' },
  { name: 'module block', text: 'module Legacy { export function f(a: string) { return a; } }\n', words: '+module +Legacy +export +function +f +a -string +return' },
  {
    name: 'parameter property',
    text: 'class Store { constructor(@Inject() private readonly name: string, public count = 0, plain = 1) {} }\n',
    words: '+constructor +@ +Inject -private -readonly +name -string -public +count +0 +plain',
  },
  { name: 'import equals', text: 'import fs = require("node:fs");\n', words: '+import +fs += +require +"node:fs"' },
  { name: 'export assignment', text: 'const Color = 1;\nexport = Color;\n', words: '+const +Color +export += +Color' },
];

const ASSERTION = { name: 'angle-bracket assertion', text: 'const size = <number>count;\n', words: '+const +size += -< -number -> +count' };

/**
 * Write one file, check that every token is the text at its offsets, and check each word.
 * @param {{ file: string, text: string, words: string }} input
 */
async function checkConstruct({ file, text, words }) {
  writeFileSync(path.join(scope, file), text);

  const source = await readSource({ file, scope });
  let token = -1;
  let offset = 0;

  for (const entry of source.tokens) {
    assert.equal(text.slice(entry.start, entry.end), entry.value);
  }

  for (const word of words.split(' ')) {
    const value = word.slice(1);

    token = source.tokens.findIndex((entry, index) => index > token && entry.value === value);
    offset = text.indexOf(value, offset);

    assert.ok(token !== -1, `${file}: no token ${value}`);
    assert.equal(source.tokens[token].start, offset, `${file}: ${value} is not at offset ${offset}`);
    assert.equal(source.tokens[token].blank, word.startsWith('-'), `${file}: ${word}`);
    offset += value.length;
  }

  assert.equal(source.code.some((entry) => entry.blank), false);
}

for (const extension of ['ts', 'tsx']) {
  describe(`syntax that does not erase, in a .${extension} file`, () => {
    for (const [index, construct] of CONSTRUCTS.entries()) {
      test(construct.name, async () => {
        await checkConstruct({ ...construct, file: `construct-${index}.${extension}` });
      });
    }
  });
}

test('an angle-bracket assertion in a .ts file is read with its type blank', async () => {
  await checkConstruct({ ...ASSERTION, file: 'assertion.ts' });
});

test('a .tsx file with non-erasable syntax keeps its JSX tokens and their offsets', async () => {
  const text = 'enum Size { Small }\nexport const view = <Box<string> size={Size.Small}>😀 {label}</Box>;\n';

  writeFileSync(path.join(scope, 'view.tsx'), text);

  const source = await readSource({ file: 'view.tsx', scope });
  const label = source.code.find((token) => token.value === 'label');
  const typeArgument = source.tokens.find((token) => token.value === 'string');

  assert.equal(label?.start, text.indexOf('label'));
  assert.equal(typeArgument?.blank, true);
  assert.deepEqual(source.code.filter((token) => token.kind === 'jsx-tag').map((token) => token.start), [text.indexOf('Box'), text.lastIndexOf('Box')]);
});

test('a file that is not valid TypeScript fails with a SourceError', async () => {
  writeFileSync(path.join(scope, 'broken.ts'), 'const = ;\n');

  await assert.rejects(readSource({ file: 'broken.ts', scope }), SourceError);
});

test('a generic JSX element that closes itself after an array attribute is read as JSX, not as a regular expression', async () => {
  const text = 'export const pick = (\n  <Picker<"a" | "b">\n    items={[\n      { value: "a" },\n    ]}\n  />\n);\n';

  writeFileSync(path.join(scope, 'picker.tsx'), text);

  const source = await readSource({ file: 'picker.tsx', scope });
  const close = source.code.find((token) => token.kind === 'jsx' && token.value === '/>');

  assert.equal(close?.start, text.indexOf('/>'));
  assert.equal(source.code.some((token) => token.kind === 'regex'), false);
  assert.deepEqual(source.tokens.filter((token) => token.value === '"a"').map((token) => token.blank), [true, false]);
});
