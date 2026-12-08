/** Schema validation tests against `schemas/report.schema.json` and Effect `decodeReport`. */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { Result, Schema } from 'effect';
import { renderJson, Report } from 'tenet/report';
import { listScreens, type GoldenScreen } from './list-screens.mts';
import { buildCheckViolated } from './screens/index.mts';
import { validateJsonSchema } from './support/index.mts';

const decodeReport = Schema.decodeUnknownResult(Report, { onExcessProperty: 'error' });

const SCHEMA_PATH = resolve(import.meta.dirname, '../../schemas/report.schema.json');

type CheckScreenSchemaInput = { readonly schema: unknown; readonly screen: GoldenScreen };

async function readCommittedSchema(): Promise<unknown> {
  const raw = await readFile(SCHEMA_PATH, 'utf-8');

  return JSON.parse(raw);
}

function checkScreenSchema({ schema, screen }: CheckScreenSchemaInput): void {
  const text = renderJson({ report: screen.report });
  const parsed: unknown = JSON.parse(text);
  const problems = validateJsonSchema({ schema, value: parsed });
  const shownProblems = JSON.stringify(problems);

  assert.deepEqual(problems, [], `${screen.name}: ${shownProblems}`);

  const decoded = decodeReport(parsed);
  const isDecoded = Result.isSuccess(decoded);

  assert.equal(isDecoded, true, `${screen.name} failed Effect Schema decode`);

  if (Result.isSuccess(decoded)) {
    assert.deepEqual(decoded.success, screen.report, `${screen.name} does not round-trip`);
  }
}

async function checkEveryScreenMatchesSchemaAndRoundTrips(): Promise<void> {
  const schema = await readCommittedSchema();

  for (const screen of listScreens()) {
    checkScreenSchema({ schema, screen });
  }
}

function buildMutatedViolatedText(): string {
  const violated = buildCheckViolated();
  const baseText = renderJson({ report: violated });
  const parsed: unknown = JSON.parse(baseText);
  const compact = JSON.stringify(parsed);

  return compact
    .replace('"state":"violated"', '"state":"broken"')
    .replace('"violated":1}', '"violated":1,"extra":1}');
}

async function checkValidatorRefusesWrongShape(): Promise<void> {
  const schema = await readCommittedSchema();
  const brokenText = buildMutatedViolatedText();
  const mutated: unknown = JSON.parse(brokenText);
  const problems = validateJsonSchema({ schema, value: mutated });
  const decoded = decodeReport(mutated);
  const isRejected = Result.isFailure(decoded);

  assert.equal(problems.length, 2);
  assert.equal(isRejected, true);
}

void describe('report schema', () => {
  void it('validates every screen against report.schema.json and round-trips through Effect Schema', async () => {
    await checkEveryScreenMatchesSchemaAndRoundTrips();
  });

  void it('refuses invalid enum values and unknown keys in both JSON Schema and Effect Schema', async () => {
    await checkValidatorRefusesWrongShape();
  });
});
