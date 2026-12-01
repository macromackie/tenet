export function run(job: { readonly name: string; execute(): void }): string {
  job.execute();

  return job.name;
}
