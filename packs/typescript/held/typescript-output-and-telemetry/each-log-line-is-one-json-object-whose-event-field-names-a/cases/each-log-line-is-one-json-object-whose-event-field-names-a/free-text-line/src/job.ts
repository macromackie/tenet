export function runJob(id: string, work: () => void): void {
  console.error(`job ${id} started`);
  work();
  console.error(`job ${id} finished`);
}
