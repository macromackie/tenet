export function readUsage(response: { data: { usage: number } }): number {
  const { usage } = response.data;

  return usage * 2;
}
