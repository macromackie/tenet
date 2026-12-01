/** The answer pipeline of `ask`, with a fake keeper. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { answerQuestion } from '../../jobs/index.mts';
import type { Answer, JobError } from '../../protocol/index.mts';
import { buildAskRequest, buildProject, openTestPorts, type TestPorts } from './support/index.mts';

const ANSWER = {
  clauses: ['money'],
  evidence: [{ line: 1, path: 'src/value.txt', text: 'ok' }],
  suggestion: 'Keep it ok.',
  text: 'Yes, the value stays ok.',
  verdict: 'yes',
} as const satisfies Answer;

/** Input of `runAsk`. Without `hasModel` the job has no models. No `question` asks for the contract's state. */
type RunAskInput = { readonly context: TestContext; readonly hasModel: boolean; readonly isSpent?: boolean; readonly question: Option.Option<string> };

/** What an ask did: its events, the fakes' calls, and the error it ends with. */
type Asked = TestPorts & { readonly error: Option.Option<JobError> };

/** Asks the keeper of a one-clause project. */
async function runAsk({ context, hasModel, isSpent = false, question }: RunAskInput): Promise<Asked> {
  const { contract, root } = await buildProject({ clauses: [{ id: 'money' }], context, files: { 'src/value.txt': 'ok\n' } });
  const asked = Option.getOrNull(question);
  const request = buildAskRequest({ contracts: [contract], payload: { contract: 'money', from: 'agent', question: asked }, root });
  const opened = openTestPorts({ request, ...(hasModel && { script: { answer: ANSWER, isSpent } }) });
  const error = await answerQuestion({ contract, ports: opened.ports, request });

  return { ...opened, error };
}

async function checkAskEmitsOneAnswerEvent(context: TestContext): Promise<void> {
  const question = Option.some('Can a refund exceed its charge?');
  const { calls, error, events } = await runAsk({ context, hasModel: true, question });
  const none = Option.none();

  assert.deepEqual(error, none);
  assert.deepEqual(calls.answer, [{ from: 'agent', question: 'Can a refund exceed its charge?' }]);
  assert.deepEqual(events, [
    { contract: 'money', event: 'progress', text: 'asking the keeper' },
    { ...ANSWER, contract: 'money', event: 'answer' },
  ]);

  const isUnchanged = events.every((event) => event.event !== 'contract');

  assert.ok(isUnchanged);
}

async function checkNullQuestionAsksKeeperTo(context: TestContext): Promise<void> {
  const question = Option.none<string>();
  const { calls } = await runAsk({ context, hasModel: true, question });
  const asked = calls.answer[0]?.question ?? '';

  assert.match(asked, /state of your contract/v);
}

async function checkWithoutModelAskEndsWith(context: TestContext): Promise<void> {
  const question = Option.some('Why?');
  const { error, events } = await runAsk({ context, hasModel: false, question });
  const codes = Option.map(error, (found) => found.code);
  const expected = Option.some('no_model');

  assert.deepEqual(codes, expected);
  assert.deepEqual(events, []);
}

async function checkOnceBudgetIsSpentAsk(context: TestContext): Promise<void> {
  const question = Option.some('Why?');
  const { calls, error, events } = await runAsk({ context, hasModel: true, isSpent: true, question });
  const codes = Option.map(error, (found) => found.code);
  const seen = { asked: calls.answer.length, codes, events };
  const expected = Option.some('budget');

  assert.deepEqual(seen, { asked: 0, codes: expected, events: [] });
}

void describe('ask', () => {
  // Clause commands/tenet-ask-never-changes-a-contract
  void it('ask emits one answer event from the keeper and never a contract event', async (context) => await checkAskEmitsOneAnswerEvent(context));
  // Clause commands/tenet-ask-never-changes-a-contract
  void it('a null question asks the keeper to explain the state of its contract', async (context) => await checkNullQuestionAsksKeeperTo(context));
  // Clause clause-state/without-a-model-key-a-clause-that-needs-reading-is-unverified-and
  void it('without a model ask ends with no_model and emits nothing', async (context) => await checkWithoutModelAskEndsWith(context));
  // Clause worker-protocol/the-worker-answers-with-json-event-lines-on-standard-output-and
  void it('once the budget is spent ask ends with budget and asks no keeper', async (context) => await checkOnceBudgetIsSpentAsk(context));
});
