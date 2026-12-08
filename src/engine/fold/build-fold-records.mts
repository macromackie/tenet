/** Private class-backed mutable state store backing one `FoldHandle`. */
import { Option } from 'effect';
import type { ProjectInventory } from '../../contracts/index.mts';
import type { DoneEvent } from '../../protocol/index.mts';
import type { Answer, Change, ClauseEdit, Failure, Funnel, Patch } from '../../report/index.mts';
import type { Decision } from '../settle-contracts.mts';
import type { FoldSnapshot, PieceEvent, RecordChangeInput } from './types.mts';

type CreateFoldStoreInput = Readonly<{ loaded: ProjectInventory }>;
type ValuesInput = Readonly<{ values: readonly number[] }>;
type MergePatchPairInput = Readonly<{ current: Option.Option<Patch>; incoming: Patch }>;
type UpdateChangeInput = Readonly<{ clause?: ClauseEdit; existing: Change; what: string }>;
type MergeChangeInput = Readonly<{ existing: Change; input: RecordChangeInput }>;
type AddCostInput = Readonly<{ usd: number }>;
type AddFailureInput = Readonly<{ failure: Failure }>;
type AddPieceInput = Readonly<{ piece: PieceEvent }>;
type KeyInput = Readonly<{ key: string }>;
type NameInput = Readonly<{ name: string }>;
type PathInput = Readonly<{ path: string }>;
type SetAnswerInput = Readonly<{ answer: Answer }>;
type SetDecisionInput = Readonly<{ decision: Decision; key: string }>;
type SetDirectoryInput = Readonly<{ directory: string; name: string }>;
type SetDoneInput = Readonly<{ done: DoneEvent }>;
type SetFunnelInput = Readonly<{ funnel: Funnel }>;
type MergePatchInput = Readonly<{ patch: Patch }>;
type AttachOptionalsInput = Readonly<{ answer: Option.Option<Answer>; base: FoldSnapshot; done: Option.Option<DoneEvent>; funnel: Option.Option<Funnel>; patch: Option.Option<Patch> }>;

function sumNumbers({ values }: ValuesInput): number {
  let total = 0;

  for (const value of values) {
    total += value;
  }

  return Math.abs(total);
}

function combinePatch({ current, incoming }: MergePatchPairInput): Patch {
  if (Option.isNone(current)) {
    return incoming;
  }

  return {
    accepted_by: [...current.value.accepted_by, ...incoming.accepted_by],
    diff: `${current.value.diff}${incoming.diff}`,
    files: [...current.value.files, ...incoming.files],
    fixes: [...current.value.fixes, ...incoming.fixes],
  };
}

function buildChangeEntry({ action, clause, path, what }: RecordChangeInput): Change {
  if (clause === undefined) {
    return { action, path, what };
  }

  return { action, clause, path, what };
}

function updateChangeEntry({ clause, existing, what }: UpdateChangeInput): Change {
  if (clause !== undefined) {
    return { ...existing, clause, what };
  }

  return { ...existing, what };
}

function mergeExistingChange({ existing, input }: MergeChangeInput): Change {
  if (input.clause === undefined) {
    return updateChangeEntry({ existing, what: input.what });
  }

  return updateChangeEntry({ clause: input.clause, existing, what: input.what });
}

type AttachAnswerInput = Readonly<{ base: FoldSnapshot; value: Option.Option<Answer> }>;
type AttachDoneInput = Readonly<{ base: FoldSnapshot; value: Option.Option<DoneEvent> }>;
type AttachFunnelInput = Readonly<{ base: FoldSnapshot; value: Option.Option<Funnel> }>;

function attachAnswer({ base, value }: AttachAnswerInput): FoldSnapshot {
  if (Option.isSome(value)) {
    return { ...base, answer: value.value };
  }

  return base;
}

function attachDone({ base, value }: AttachDoneInput): FoldSnapshot {
  if (Option.isSome(value)) {
    return { ...base, done: value.value };
  }

  return base;
}

function attachFunnel({ base, value }: AttachFunnelInput): FoldSnapshot {
  if (Option.isSome(value)) {
    return { ...base, funnel: value.value };
  }

  return base;
}

function attachSnapshotOptionals({ answer, base, done, funnel, patch }: AttachOptionalsInput): FoldSnapshot {
  const withAnswer = attachAnswer({ base, value: answer });
  const withDone = attachDone({ base: withAnswer, value: done });
  const withFunnel = attachFunnel({ base: withDone, value: funnel });

  if (Option.isSome(patch)) {
    return { ...withFunnel, patch: patch.value };
  }

  return withFunnel;
}

/** Private mutable store owned by one `FoldHandle`. */
export class FoldStore {
  readonly #directories: Map<string, string>;
  readonly #knownFiles: ReadonlySet<string>;
  readonly #changes: Change[] = [];
  readonly #costs: number[] = [];
  readonly #failures: Failure[] = [];
  readonly #pieces: PieceEvent[] = [];
  readonly #decisions = new Map<string, Decision>();
  readonly #raisedQuestionKeys = new Set<string>();
  readonly #touchedContractNames = new Set<string>();
  readonly #answerSlot: Option.Option<Answer>[] = [Option.none()];
  readonly #doneSlot: Option.Option<DoneEvent>[] = [Option.none()];
  readonly #funnelSlot: Option.Option<Funnel>[] = [Option.none()];
  readonly #patchSlot: Option.Option<Patch>[] = [Option.none()];
  readonly #flags: boolean[] = [false, false];

  constructor({ loaded }: CreateFoldStoreInput) {
    const entries: readonly (readonly [string, string])[] = loaded.contracts.map((contract) => [contract.name, contract.dir]);

    this.#directories = new Map(entries);
    this.#knownFiles = new Set(loaded.files);
  }

  addCost({ usd }: AddCostInput): void {
    this.#costs.push(usd);
  }

  addFailure({ failure }: AddFailureInput): void {
    this.#failures.push(failure);
  }

  addPiece({ piece }: AddPieceInput): void {
    this.#pieces.push(piece);
  }

  addRaisedQuestionKey({ key }: KeyInput): void {
    this.#raisedQuestionKeys.add(key);
  }

  addTouchedContract({ name }: NameInput): void {
    this.#touchedContractNames.add(name);
  }

  readDirectory({ name }: NameInput): Option.Option<string> {
    const found = this.#directories.get(name);

    return Option.fromUndefinedOr(found);
  }

  hasCreatedPath({ path }: PathInput): boolean {
    return this.#changes.some((change) => change.path === path && change.action === 'created');
  }

  hasFunnel(): boolean {
    const current = this.#funnelSlot[0] ?? Option.none<Funnel>();

    return Option.isSome(current);
  }

  hasKnownFile({ path }: PathInput): boolean {
    return this.#knownFiles.has(path);
  }

  isBroken(): boolean {
    return this.#flags[0] === true;
  }

  markBroken(): void {
    this.#flags.splice(0, 1, true);
  }

  markCancelled(): void {
    this.#flags.splice(1, 1, true);
  }

  markDecisionUncacheable({ key }: KeyInput): void {
    const earlier = this.#decisions.get(key);

    if (earlier !== undefined) {
      this.#decisions.set(key, { ...earlier, isCacheable: false });
    }
  }

  mergePatch({ patch }: MergePatchInput): void {
    const current = this.#patchSlot[0] ?? Option.none<Patch>();
    const combined = combinePatch({ current, incoming: patch });
    const next = Option.some(combined);

    this.#patchSlot.splice(0, 1, next);
  }

  readDone(): Option.Option<DoneEvent> {
    return this.#doneSlot[0] ?? Option.none<DoneEvent>();
  }

  setAnswer({ answer }: SetAnswerInput): void {
    const next = Option.some(answer);

    this.#answerSlot.splice(0, 1, next);
  }

  setDecision({ decision, key }: SetDecisionInput): void {
    this.#decisions.set(key, decision);
  }

  setDirectory({ directory, name }: SetDirectoryInput): void {
    this.#directories.set(name, directory);
  }

  setDone({ done }: SetDoneInput): void {
    const next = Option.some(done);

    this.#doneSlot.splice(0, 1, next);
  }

  setFunnel({ funnel }: SetFunnelInput): void {
    const next = Option.some(funnel);

    this.#funnelSlot.splice(0, 1, next);
  }

  sumCosts(): number {
    return sumNumbers({ values: this.#costs });
  }

  upsertChange(input: RecordChangeInput): void {
    const index = this.#changes.findIndex((change) => change.path === input.path);

    if (index !== -1) {
      const existing = this.#changes[index];

      if (existing !== undefined) {
        const updated = mergeExistingChange({ existing, input });

        this.#changes.splice(index, 1, updated);

        return;
      }
    }

    const created = buildChangeEntry(input);

    this.#changes.push(created);
  }

  readSnapshot(): FoldSnapshot {
    const base: FoldSnapshot = {
      changes: [...this.#changes],
      costs: [...this.#costs],
      decisions: new Map(this.#decisions),
      failures: [...this.#failures],
      isBroken: this.#flags[0] === true,
      isCancelled: this.#flags[1] === true,
      pieces: [...this.#pieces],
      raisedQuestionKeys: new Set(this.#raisedQuestionKeys),
      touchedContractNames: new Set(this.#touchedContractNames),
    };

    const answer = this.#answerSlot[0] ?? Option.none<Answer>();
    const done = this.#doneSlot[0] ?? Option.none<DoneEvent>();
    const funnel = this.#funnelSlot[0] ?? Option.none<Funnel>();
    const patch = this.#patchSlot[0] ?? Option.none<Patch>();

    return attachSnapshotOptionals({ answer, base, done, funnel, patch });
  }
}
