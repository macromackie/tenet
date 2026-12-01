/** Tests of the questions that keepers raise, through `createKeepers` with the replay runtime. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { deriveQuestionId } from '../../protocol/index.mts';
import { openKeepers, readKeeper } from './support/index.mts';

const CLAUSE = 'an-empty-batch-returns-an-empty-result';

const ANSWER_TURN = { calls: [{ arguments: { clauses: [], evidence: [], text: 'yes' }, tool: 'submit_answer' }] };

const RAISED = { clause: CLAUSE, kind: 'disagreement', options: [{ effect: { do: 'drop' }, key: 'drop', label: 'Drop it' }], text: 'x' };

/** Clause: keepers/a-keeper-has-five-tools-read-run-write-ask-and-raise (raise and the question id). */
async function checkRaise(): Promise<void> {
  const id = deriveQuestionId({ clause: CLAUSE, kind: 'disagreement', text: 'x' });
  const turns = [{ calls: [{ arguments: RAISED, tool: 'raise' }] }, ANSWER_TURN];
  const opened = await openKeepers({ contracts: ['refunds'], recordings: [{ contract: 'refunds', job: 'answer', turns }] });

  await readKeeper({ name: 'refunds', opened }).answer({ from: 'lead', question: 'Did the behavior change?' });
  await opened.close();

  const withoutClause = deriveQuestionId({ kind: 'new_clause', text: 'x' });
  const emptyClause = deriveQuestionId({ clause: '', kind: 'new_clause', text: 'x' });
  const { events } = opened.readSeen();

  assert.deepEqual([id, withoutClause], ['q-15a951eb', emptyClause]);
  assert.deepEqual(events, [{ contract: 'refunds', event: 'question', question: { ...RAISED, asked_by: 'keeper', id } }]);
}

/** Clause: keepers/a-keeper-has-five-tools-read-run-write-ask-and-raise (a keeper cannot raise a kind that Tenet raises itself). */
async function checkRuledKinds(): Promise<void> {
  const ruled = ['behavior_change', 'failing_derived', 'pack_update'].map((kind) => ({ calls: [{ arguments: { ...RAISED, kind }, tool: 'raise' }] }));
  const opened = await openKeepers({ contracts: ['refunds'], recordings: [{ contract: 'refunds', job: 'answer', turns: [...ruled, ANSWER_TURN] }] });

  await readKeeper({ name: 'refunds', opened }).answer({ from: 'lead', question: 'Did the behavior change?' });
  await opened.close();

  const { events } = opened.readSeen();

  assert.deepEqual(events, []);
}

/** Clause: gate/the-gate-applies-a-case-to-a-copy-of-the-project-and-never-chang (a question about a case reaches no one). */
async function checkRaiseOnCase(): Promise<void> {
  const submit = { arguments: { decisions: [{ clause: CLAUSE, findings: [], state: 'violated', why: 'The case breaks it.' }] }, tool: 'submit_check' };
  const turns = [{ calls: [{ arguments: RAISED, tool: 'raise' }] }, { calls: [submit] }];
  const opened = await openKeepers({ contracts: ['refunds'], recordings: [{ contract: 'refunds', job: 'check', turns }] });
  const tree = { case: { edits: [] }, root: opened.root };
  const decisions = await readKeeper({ name: 'refunds', opened }).check({ clauses: [CLAUSE], diff: null, failures: [], tree });
  const { events, jobs } = opened.readSeen();
  const names = jobs[0]?.tools.map((tool) => tool.name);

  await opened.close();
  assert.deepEqual([decisions[0]?.state, names, events], ['violated', ['read', 'run', 'raise'], []]);
}

void describe('a keeper that raises a question', () => {
  void it('emit a question whose id is the BLAKE3 of kind, clause and text', async () => await checkRaise());
  void it('refuse a kind that Tenet raises itself', async () => await checkRuledKinds());
  void it('emit no question while it reads a case', async () => await checkRaiseOnCase());
});
