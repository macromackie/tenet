export function load(path: string, files: Map<string, string>): string {
  const text = files.get(path);

  if (text === undefined) {
    throw new Error(`Could not open ${JSON.stringify(path)}`);
  }

  return text;
}
