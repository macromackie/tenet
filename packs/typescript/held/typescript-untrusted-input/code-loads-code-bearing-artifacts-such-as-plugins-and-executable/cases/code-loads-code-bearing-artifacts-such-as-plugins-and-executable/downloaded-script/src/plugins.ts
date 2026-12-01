import { Script } from 'node:vm';

export async function installPlugin(url: string): Promise<void> {
  const source = await (await fetch(url)).text();

  new Script(source).runInThisContext();
}
