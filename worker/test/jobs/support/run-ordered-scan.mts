/** Running a `scan` job on a project of several contracts, on fake models, counting the clause exams in flight. */
import { join } from 'node:path';
import { Option, type Result } from 'effect';
import { type AdmitExamInput, type ExamPlace, type Ports, type Refusal, type ReserveExamsInput, scanProject } from '../../../jobs/index.mts';
import type { JobError, Request } from '../../../protocol/index.mts';
import { answerSurvey } from './answer-survey.mts';
import type { FakeScript } from './build-fake-models.mts';
import type { OrderedProject } from './build-ordered-project.mts';
import { SETTINGS } from './build-request.mts';
import { openTestPorts, type TestPorts } from './open-test-ports.mts';

/** Input of `runOrderedScan`: the project, as built or as an earlier scan left it, and the fakes. */
export type RunOrderedScanInput = OrderedProject & { readonly script: FakeScript };

/**
 * What the scan did and the error it ended with, if any, the clauses whose exams started in the order they started,
 * and the most in flight at once.
 */
export type OrderedScan = TestPorts & { readonly error: Option.Option<JobError>; readonly mostInFlight: number; readonly started: readonly string[] };

/** The clause exams that started so far, in order, and how many are and were in flight at once. */
class ExamCounts {
  readonly #state = { inFlight: 0, mostInFlight: 0 };
  readonly #started: string[] = [];

  /** The most clause exams that were in flight at once. */
  get mostInFlight(): number {
    return this.#state.mostInFlight;
  }

  /** The clauses whose exams started, in the order they started. */
  get started(): readonly string[] {
    return this.#started;
  }

  /** Counts a clause exam that starts. */
  addStart(clause: string): void {
    this.#started.push(clause);

    this.#state.inFlight += 1;
    this.#state.mostInFlight = Math.max(this.#state.mostInFlight, this.#state.inFlight);
  }

  /** Counts a clause exam that ended. */
  addEnd(): void {
    this.#state.inFlight -= 1;
  }
}

/** Input of `countExams`. */
type CountExamsInput = { readonly counts: ExamCounts; readonly ports: Ports };

/** The ports, with every clause exam the job's queue admits counted while it runs. */
function countExams({ counts, ports }: CountExamsInput): Ports {
  function countPlace(place: ExamPlace): ExamPlace {
    async function admitCounted<Value>(input: AdmitExamInput<Value>): Promise<Result.Result<Value, Refusal>> {
      async function runCounted(): Promise<Value> {
        counts.addStart(place.clause.id);

        const value = await input.run();

        counts.addEnd();

        return value;
      }

      return await place.admit({ ...input, run: runCounted });
    }

    return { admit: admitCounted, clause: place.clause };
  }

  function reserveExams({ clauses }: ReserveExamsInput): readonly ExamPlace[] {
    const places = ports.reserveExams({ clauses });

    return places.map((place) => countPlace(place));
  }

  return { ...ports, reserveExams };
}

/** Scans the whole project on the fakes, and returns what it did. */
export async function runOrderedScan({ contracts, root, script }: RunOrderedScanInput): Promise<OrderedScan> {
  const request: Request<'scan'> = { contracts, job: 'scan', payload: { files: ['src/value.txt'], paths: [] }, protocol: 1, root, settings: SETTINGS, state_dir: join(root, '.tenet') };
  const opened = openTestPorts({ request, script });
  const counts = new ExamCounts();
  const ports = countExams({ counts, ports: opened.ports });
  const lead = { emit: ports.emit, model: SETTINGS.models.lead, runAgent: answerSurvey, tools: [ports.lead.read] };
  const models = Option.getOrThrow(ports.models);
  const error = await scanProject({ home: { isPrivate: false, root, stateDirectory: request.state_dir }, lead, models, ports, request });

  return { ...opened, error, mostInFlight: counts.mostInFlight, started: counts.started };
}
