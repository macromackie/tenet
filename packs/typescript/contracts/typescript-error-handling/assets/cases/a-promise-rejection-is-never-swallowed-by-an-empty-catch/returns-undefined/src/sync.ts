export function startSync(run: () => Promise<void>): void {
  void run().catch(() => undefined);
}
