export function readUsage(response: { data: { usage: number } }): number {
  const usage = response.data.usage;

  return usage * 2;
}
