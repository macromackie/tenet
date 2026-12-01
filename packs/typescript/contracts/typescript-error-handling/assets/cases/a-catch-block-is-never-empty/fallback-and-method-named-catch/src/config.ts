export class Recorder {
  readonly failures: unknown[] = [];

  record(error: unknown): void {
    this.failures.push(error);
  }

  catch(): void {}
}

export function parseConfig(text: string, recorder: Recorder): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    recorder.record(error);
    return {};
  } finally {
    recorder.catch();
  }
}
