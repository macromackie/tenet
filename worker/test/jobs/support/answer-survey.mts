/** The lead of a test scan: it answers the survey only. */
import { Option } from 'effect';
import type { AgentInput, AgentOutcome } from '../../../protocol/index.mts';

/** The survey sorts the one file, which the contracts on disk govern, so the scan drafts no contract. */
const SURVEYED = { costUsd: 0, submitted: { not_code: [], pieces: [{ imports: [], kind: 'function', path: 'src/value.txt', reason: '', split: [] }] }, turns: 1 } as const satisfies AgentOutcome;

/** Any other lead job finds the budget spent, so a draft the scan would start ends without one. */
const SPENT = { costUsd: 0, failed: { kind: 'budget', message: 'the run spent its dollar budget' } } as const satisfies AgentOutcome;

/** The lead answers the survey only. */
export async function answerSurvey(agent: AgentInput): Promise<AgentOutcome> {
  const surveyed = Option.liftPredicate(SURVEYED, () => agent.job.startsWith('survey-'));
  const outcome = Option.getOrElse(surveyed, (): AgentOutcome => SPENT);

  return await Promise.resolve(outcome);
}
