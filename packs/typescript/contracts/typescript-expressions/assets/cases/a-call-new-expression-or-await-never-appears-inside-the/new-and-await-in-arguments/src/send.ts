declare function send(request: Request, body: string): Promise<void>;
declare function readBody(): Promise<string>;

export async function run(url: string): Promise<void> {
  await send(new Request(url), await readBody());
}
