export async function load(read: () => Promise<string>, ms: number): Promise<string> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
  const text = await read();
  return text.trim();
}
