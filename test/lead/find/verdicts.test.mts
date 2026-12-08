/** Tests of what each verdict of the second reader turns into. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { Option, Result, Schema } from 'effect';
import { protectStatedClause, settleVerdict, type FoundCandidate, type Judgment } from 'tenet/lead';
import { Event, type AgentInput, type AgentOutcome, type ContractChange, type Source } from 'tenet/protocol';
import { buildCandidate, buildEmitter, buildFakeAgent, buildReadTool, buildSubmitted } from './support/index.mts';

type RunScenarioInput = { readonly found?: FoundCandidate['source']; readonly judgment: Judgment; readonly outcomes?: readonly AgentOutcome[]; readonly source: Source };
type Scenario = { readonly candidate: FoundCandidate; readonly emitted: readonly Event[]; readonly jobs: readonly AgentInput[]; readonly shouldFix: boolean };
type QuestionOf = Extract<Event, { event: 'question' }>['question'];

const encodeEvent = Schema.encodeUnknownResult(Event, { onExcessProperty: 'error' });
const INTENDED: Judgment = { reason: 'the cap is documented as soft', verdict: 'intended' };
const UNCLEAR: Judgment = { ...INTENDED, verdict: 'unclear' };
const BUG: Judgment = { ...INTENDED, verdict: 'bug' };
const REWRITTEN = 'A refund exceeds its charge by at most one cent.';
const REPLACE = buildSubmitted({ submitted: { action: 'replace', sentence: REWRITTEN } });
const DROP = buildSubmitted({ submitted: { action: 'drop' } });
const FAILED: AgentOutcome = { costUsd: 0, failed: { kind: 'provider', message: 'timed out' } };
const DERIVED = { from: 'the doc comment on `refund()`', type: 'derived' } as const;
const STATED = { by: '@macromackie', on: '2026-11-30', type: 'stated' } as const;

async function runScenario({ found = 'check', judgment, outcomes = [], source }: RunScenarioInput): Promise<Scenario> {
  const candidate = buildCandidate({ found, source });
  const { emit, emitted } = buildEmitter();
  const { inputs, runAgent } = buildFakeAgent({ outcomes });
  const { read } = buildReadTool();
  const settlement = await settleVerdict({ candidate, emit, judgment, model: 'lead/model', read, runAgent });
  const encoded = emitted.map((event) => encodeEvent(event));
  const isValid = encoded.every((result) => Result.isSuccess(result));

  assert.deepEqual(settlement.events, emitted);
  assert.ok(isValid, 'every emitted event matches the protocol schema');

  return { candidate, emitted, jobs: inputs, shouldFix: settlement.shouldFix };
}

function readQuestion(scenario: Scenario): QuestionOf {
  const [first] = scenario.emitted;

  assert.equal(scenario.emitted.length, 1);
  assert.equal(first?.event, 'question');

  return first.question;
}

function readChange(scenario: Scenario): ContractChange {
  const [first] = scenario.emitted;

  assert.equal(scenario.emitted.length, 1);
  assert.equal(first?.event, 'contract');

  return first.change;
}

/** Clause: a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (only a bug is fixed). */
async function checkBugGoesToFix(): Promise<void> {
  const scenario = await runScenario({ judgment: BUG, source: { type: 'observed' } });

  assert.deepEqual([scenario.shouldFix, scenario.emitted, scenario.jobs.length], [true, [], 0]);
}

/** Clause: a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (an unclear candidate becomes an `unclear_bug` question). */
async function checkUnclearRaisesQuestion(): Promise<void> {
  const scenario = await runScenario({ judgment: UNCLEAR, source: DERIVED });
  const question = readQuestion(scenario);
  const text = 'The code fails the clause "A refund never exceeds its charge." Is that a bug in the code?';
  const bytes = new TextEncoder().encode(`unclear_bug\0${scenario.candidate.clause.id}\0${text}`);
  const digest = blake3(bytes);
  const hash = bytesToHex(digest);
  const id = `q-${hash.slice(0, 8)}`;
  const options = [{ effect: { do: 'fix' }, key: 'b', label: 'a bug: fix the code' }, { effect: { do: 'drop' }, key: 'i', label: 'intended: the code is right' }];

  assert.equal(scenario.shouldFix, false);
  assert.deepEqual(question, { asked_by: 'examiner', clause: scenario.candidate.clause.id, detail: INTENDED.reason, id, kind: 'unclear_bug', line: 4, options, path: 'src/refunds.ts', text });
}

/** Clause: the-lead-never-changes-a-stated-clause-or-a-pack-clause-and (the examiner's unclear on a stated clause is an ordinary question). */
async function checkUnclearStated(): Promise<void> {
  const scenario = await runScenario({ judgment: UNCLEAR, source: STATED });
  const question = readQuestion(scenario);

  assert.deepEqual([question.kind, scenario.jobs.length], ['unclear_bug', 0]);
}

/** Clause: a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (an intended clause is rewritten by the lead and keeps its source). */
async function checkRewriteKeepsSource(): Promise<void> {
  const derived = await runScenario({ judgment: INTENDED, outcomes: [REPLACE], source: DERIVED });
  const observed = await runScenario({ judgment: INTENDED, outcomes: [REPLACE], source: { type: 'observed' } });
  const { id } = derived.candidate.clause;
  const [job] = derived.jobs;
  const tools = job?.tools.map((tool) => tool.name);

  const changes = [readChange(derived), readChange(observed)];

  assert.deepEqual(changes, [{ replace_clause: { id, sentence: REWRITTEN, source: DERIVED } }, { replace_clause: { id, sentence: REWRITTEN, source: { type: 'observed' } } }]);
  assert.deepEqual([job?.role, job?.model, tools], ['lead', 'lead/model', ['read']]);
  assert.match(job?.message ?? '', /the cap is documented as soft/v);
}

/** Clause: a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (an intended clause is dropped). */
async function checkDropped(): Promise<void> {
  const dropped = await runScenario({ judgment: INTENDED, outcomes: [DROP], source: DERIVED });
  const failedObserved = await runScenario({ judgment: INTENDED, outcomes: [FAILED], source: { type: 'observed' } });
  const { id } = dropped.candidate.clause;

  const changes = [readChange(dropped), readChange(failedObserved)];

  assert.deepEqual(changes, [{ drop_clause: { id } }, { drop_clause: { id } }]);
}

/** A derived clause whose rewrite failed, or gave a sentence the format refuses, raises a `failing_derived` question. */
async function checkFailedDerivedAsks(): Promise<void> {
  const long = 'x'.repeat(201);
  const tooLong = buildSubmitted({ submitted: { action: 'replace', sentence: `${long}.` } });

  for (const outcome of [FAILED, tooLong]) {
    // oxlint-disable-next-line no-await-in-loop -- Scenarios run in turn so each keeps its own fake agent.
    const scenario = await runScenario({ judgment: INTENDED, outcomes: [outcome], source: DERIVED });
    const question = readQuestion(scenario);

    assert.deepEqual([question.kind, question.asked_by], ['failing_derived', 'lead']);
  }
}

/** Clause: the-lead-never-changes-a-stated-clause-or-a-pack-clause-and. */
async function checkStatedAndPackAsk(): Promise<void> {
  for (const source of [STATED, { type: 'pack' } as const]) {
    // oxlint-disable-next-line no-await-in-loop -- Scenarios run in turn so each keeps its own fake agent.
    const scenario = await runScenario({ judgment: INTENDED, outcomes: [REPLACE], source });
    const question = readQuestion(scenario);

    assert.deepEqual([question.kind, question.asked_by, scenario.jobs.length], ['disagreement', 'examiner', 0]);
  }
}

/** Clause: the-lead-never-changes-a-stated-clause-or-a-pack-clause-and (the rule itself leaves other sources alone). */
function checkProtectRuleBySource(): void {
  const sources: readonly Source[] = [{ type: 'stated' }, { type: 'pack' }, DERIVED, { type: 'observed' }];

  const asked = sources.map((source) => {
    const candidate = buildCandidate({ source });
    const question = protectStatedClause({ candidate, judgment: INTENDED });

    return Option.isSome(question);
  });

  assert.deepEqual(asked, [true, true, false, false]);
}

/** A shadow candidate judged intended changes nothing, and an unclear one asks with a `note` answer. */
async function checkShadowCandidate(): Promise<void> {
  const intended = await runScenario({ found: 'shadow', judgment: INTENDED, source: { type: 'observed' } });
  const unclear = await runScenario({ found: 'shadow', judgment: UNCLEAR, source: { type: 'observed' } });
  const question = readQuestion(unclear);

  assert.deepEqual([intended.emitted, intended.jobs.length], [[], 0]);
  assert.equal(question.options[1]?.effect.do, 'note');
}

void describe('lead settleVerdict', () => {
  void it('sends a bug on to the fix loop and emits nothing', async () => await checkBugGoesToFix());
  void it('raises an unclear_bug question whose id follows the contract format', async () => await checkUnclearRaisesQuestion());
  void it('turns the examiner\'s unclear on a stated clause into an unclear_bug question', async () => await checkUnclearStated());
  void it('replaces an intended clause with the lead\'s rewrite and keeps its source', async () => await checkRewriteKeepsSource());
  void it('drops an intended clause when the lead drops it, or an observed one when the rewrite fails', async () => await checkDropped());
  void it('asks a failing_derived question when a derived clause cannot be rewritten', async () => await checkFailedDerivedAsks());
  void it('never changes a stated or pack clause and asks a person instead', async () => await checkStatedAndPackAsk());
  void it('protects only stated and pack clauses', () => checkProtectRuleBySource());
  void it('handles a shadow candidate', async () => await checkShadowCandidate());
});
