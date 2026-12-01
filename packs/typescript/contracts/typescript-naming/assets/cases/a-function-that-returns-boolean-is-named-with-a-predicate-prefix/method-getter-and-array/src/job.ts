export class Job {
  readonly #attempts: number;

  constructor(attempts: number) {
    this.#attempts = attempts;
  }

  canRetry(): boolean {
    return this.#attempts < 3;
  }

  get isFresh(): boolean {
    return this.#attempts === 0;
  }
}

export function readFlags(jobs: readonly Job[]): readonly boolean[] {
  return jobs.map((job) => job.canRetry());
}
