import type { BunRequest } from "bun";
import type { Actor } from "../access.ts";
import { AppError, type ErrorCode } from "../errors.ts";
import { loadActor } from "../members/sessions.ts";

/** What a route gets: the request, and the id in its path if there is one. */
export type Call = {
  id: string;
  request: Request;
};

const STATUS: Record<ErrorCode, number> = {
  invalid: 400,
  "signed-out": 401,
  forbidden: 403,
  "not-found": 404,
  conflict: 409,
};

/** A route that needs no sign-in. What it returns is sent as JSON. */
export function open(run: (call: Call) => Promise<unknown>) {
  return async (request: BunRequest): Promise<Response> => {
    try {
      const { id = "" } = request.params as { id?: string };
      const result = await run({ id, request });
      return result === undefined ? new Response(null, { status: 204 }) : Response.json(result);
    } catch (error) {
      return failure(error);
    }
  };
}

/** A route for people who have signed in. It is told who they are. */
export function signedIn(run: (actor: Actor, call: Call) => Promise<unknown>) {
  return open(async (call) => {
    const token = call.request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    return run(await loadActor(token), call);
  });
}

function failure(error: unknown): Response {
  if (error instanceof AppError)
    return Response.json({ error: error.message }, { status: STATUS[error.code] });
  console.error(error);
  return Response.json({ error: "Something went wrong on our side." }, { status: 500 });
}
