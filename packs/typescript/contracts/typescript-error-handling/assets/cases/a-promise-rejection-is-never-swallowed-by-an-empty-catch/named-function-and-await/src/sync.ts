export function startSync(run: () => Promise<void>, report: (error: unknown) => void): void {
  run().catch(function onFailure(error: unknown) {
    report(error);
  });
}

export async function syncOnce(run: () => Promise<void>, report: (error: unknown) => void): Promise<void> {
  try {
    await run();
  } catch (error) {
    report(error);
  }
}
