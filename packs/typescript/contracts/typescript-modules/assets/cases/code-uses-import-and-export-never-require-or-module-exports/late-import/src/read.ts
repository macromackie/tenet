type Loader = { readonly require: (name: string) => unknown };

// Never call require('node:fs') here.
export async function readText(path: string, loader: Loader): Promise<string> {
  const { readFile } = await import('node:fs/promises');
  loader.require('note: module.exports is CommonJS');
  return readFile(path, 'utf-8');
}
