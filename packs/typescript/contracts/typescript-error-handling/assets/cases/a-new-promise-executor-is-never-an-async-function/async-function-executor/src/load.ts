export function load(read: () => Promise<string>): Promise<string> {
  return new Promise<string>(async function (resolve) {
    resolve(await read());
  });
}
