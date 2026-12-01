export type Options = { dryRun?: boolean };

export function run(options: Options, apply: () => void): void {
  if (options.dryRun) {
    return;
  }

  apply();
}
