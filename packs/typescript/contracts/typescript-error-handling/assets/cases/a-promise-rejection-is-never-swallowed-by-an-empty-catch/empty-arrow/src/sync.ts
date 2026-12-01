export function startSync(run: () => Promise<void>): void {
  run().catch((error: unknown) => {});
}
