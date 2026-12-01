export function startSync(run: () => Promise<void>, report: (error: unknown) => void): void {
  run().catch((error: unknown) => {
    report(error);
  });
}
