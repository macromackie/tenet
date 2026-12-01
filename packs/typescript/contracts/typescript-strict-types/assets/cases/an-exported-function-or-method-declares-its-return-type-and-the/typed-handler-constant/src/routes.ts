type Request = { readonly params: Readonly<Record<string, string>> };
type Response = { readonly body: string; readonly status: number };

/** A route handler: every handler of the server has this one signature. */
export type Handler = (request: Request) => Promise<Response>;

/** Answers with the id the path names. */
export const showOrder: Handler = async (request) => ({ body: request.params['id'] ?? '', status: 200 });
