/** Focused tests for language-aware `fixed-surface` symbol extraction across JS/TS, Rust, and Go. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { buildFixedContracts } from 'tenet/lead';
import { writeProject } from '../survey/index.mts';
import { buildSettings } from './index.mts';

type ExtractSurfaceInput = Readonly<{ files: readonly (readonly [string, string])[] }>;

const NAME_PAIR_STEP = 2;
const NAME_ARGS_OFFSET = 4;

function parseNameCheckArgs(args: readonly string[]): ReadonlyMap<string, readonly string[]> {
  const extractedNames = new Map<string, readonly string[]>();

  for (let index = 0; index < args.length; index += NAME_PAIR_STEP) {
    const file = args[index];
    const names = (args[index + 1] ?? '').split(' ').filter((name) => name.length > 0);

    if (file !== undefined) {
      extractedNames.set(file, names);
    }
  }

  return extractedNames;
}

async function readExtractedNamesByFile({ files }: ExtractSurfaceInput): Promise<ReadonlyMap<string, readonly string[]>> {
  const root = await writeProject({ files });
  const paths = files.map(([path]) => path);
  const settings = buildSettings({ fixed: { surface: ['src/**'] } });
  const { contracts } = await buildFixedContracts({ files: paths, home: { isPrivate: false, root, stateDirectory: `${root}/.tenet` }, settings });
  const surface = contracts.find((contract) => contract.name === 'fixed-surface');
  const checks = Object.values(surface?.receipt?.clauses ?? {}).flatMap((entry) => entry.checks);
  const args = checks.at(1)?.run.slice(NAME_ARGS_OFFSET) ?? [];

  return parseNameCheckArgs(args);
}

/** JS/TS: block comments, multiline re-exports, `export abstract class`, `export const enum`, capitalized types, and private exclusion. */
async function checkJsTsSurfaceExtraction(): Promise<void> {
  const sourceA = [
    'const privateConfig = "#not-a-comment";',
    'type Input = { value: number };',
    '/* inline doc */ export function computeTotal(x: Input): number { return x.value; }',
    'export abstract class BaseWidget {}',
    'export const enum Mode { Fast, Safe }',
    'export type Type = string;',
    'export type Module = string;',
    'export {',
    '  alphaExport,',
    '  type Match,',
    '};',
    'export type { Case, Default };',
    'const alphaExport = 1;',
  ].join('\n');

  const sourceB = 'import { computeTotal, BaseWidget, Mode, Type, Module, alphaExport, Match, Case, Default } from "./a";\n// privateConfig Input\nconst used = [computeTotal, BaseWidget, Mode, alphaExport, privateConfig, Input];\nexport type Ref = Type | Module | Match | Case | Default;\n';
  const extracted = await readExtractedNamesByFile({ files: [['src/a.ts', sourceA], ['src/b.ts', sourceB]] });
  const names = extracted.get('src/a.ts');

  assert.deepEqual(names, ['BaseWidget', 'Case', 'Default', 'Match', 'Mode', 'Module', 'Type', 'alphaExport', 'computeTotal']);
}

/** Rust: preserves `#[attr]` and lifetimes, extracts `pub const fn`, `pub use`, `macro_rules!`, capitalized types, and skips private items. */
async function checkRustSurfaceExtraction(): Promise<void> {
  const libRs = [
    'fn private_helper() {}',
    'struct PrivateState;',
    '#[derive(Debug)]',
    "pub struct Struct<'a> { pub name: &'a str }",
    'pub trait Trait {}',
    'pub const fn calc_limit() -> usize { 4 }',
    'pub use crate::inner::{None, Null, Void, Class};',
    'macro_rules! make_rule { () => {}; }',
  ].join('\n');

  const mainRs = 'use crate::{Struct, Trait, calc_limit, None, Null, Void, Class, make_rule};\nfn private_helper() { let _ = (PrivateState, Struct, Trait, calc_limit, None, Null, Void, Class, make_rule); }\n';
  const extracted = await readExtractedNamesByFile({ files: [['src/lib.rs', libRs], ['src/main.rs', mainRs]] });
  const names = extracted.get('src/lib.rs');

  assert.deepEqual(names, ['Class', 'None', 'Null', 'Struct', 'Trait', 'Void', 'calc_limit', 'make_rule']);
}

/** Go: extracts grouped `const (...)`, `type (...)`, and `var (...)` blocks without freezing struct field names. */
async function checkGoGroupedSurfaceExtraction(): Promise<void> {
  const defsGo = [
    'package demo',
    'const (',
    '  MaxRetries = 3',
    '  MinRetries = 1',
    ')',
    'type (',
    '  Widget struct {',
    '    InternalField int',
    '  }',
    '  AliasName string',
    ')',
    'var (',
    '  DefaultTimeout = 5',
    ')',
  ].join('\n');

  const useGo = 'package demo\nfunc Use() { _ = Widget{InternalField: MaxRetries + MinRetries + DefaultTimeout}; var _ AliasName }\n';
  const extracted = await readExtractedNamesByFile({ files: [['src/defs.go', defsGo], ['src/use.go', useGo]] });
  const names = extracted.get('src/defs.go');

  assert.deepEqual(names, ['AliasName', 'DefaultTimeout', 'MaxRetries', 'MinRetries', 'Widget']);
}

void describe('readSharedNames surface extraction', () => {
  void it('handles JS/TS block comments, multiline re-exports, capitalized types, and private exclusion', async () => await checkJsTsSurfaceExtraction());
  void it('handles Rust attributes, lifetimes, pub const fn, pub use, macro_rules!, and private exclusion', async () => await checkRustSurfaceExtraction());
  void it('handles Go grouped const/type/var blocks without freezing struct fields', async () => await checkGoGroupedSurfaceExtraction());
});
