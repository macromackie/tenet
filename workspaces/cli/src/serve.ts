// Shows the traces of earlier runs in a browser on this machine.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import theme from "../../design/ui/theme.css" with { type: "text" };
import page from "./page.html" with { type: "text" };
import { readJson } from "./memory.ts";
import { type Recorded, tracesFolder } from "./trace.ts";

const PORT = 4747;
const HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
};

/** What the list of runs says about one of them. */
function brief(id: string, { started, branch, files, agents, ms, open, unfinished }: Recorded) {
  const cost = agents.flatMap(({ calls }) => calls).reduce((sum, call) => sum + (call.cost ?? 0), 0);
  return { id, started, branch, files, agents: agents.length, ms, open, unfinished, cost };
}

/** Serves the traces in `folder` until it is stopped. They hold code, so only this machine can read them. */
export function serve(folder: string, port = PORT): Bun.Server<undefined> {
  const html = page.replace("/* theme */", () => theme);
  const traces = tracesFolder(folder);
  const names = () =>
    existsSync(traces)
      ? readdirSync(traces)
          .filter((name) => name.endsWith(".json"))
          .toSorted()
          .toReversed()
      : [];
  const read = (name: string) => readJson(join(traces, name)) as Recorded;
  const answer = ({ url, headers }: Request): Response => {
    // A web page can point a name of its own at this machine, and would then be allowed to read the answer.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(headers.get("host") ?? ""))
      return new Response("Open this page as localhost.", { status: 403 });
    const { pathname } = new URL(url);
    if (pathname === "/")
      return new Response(html, {
        headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" },
      });
    if (pathname === "/runs")
      return Response.json(
        names().map((name) => brief(name, read(name))),
        { headers: HEADERS },
      );
    const name = names().find((each) => pathname === `/runs/${each}`);
    return name
      ? Response.json(read(name), { headers: HEADERS })
      : new Response("There is no such run.", { status: 404 });
  };
  const options = { hostname: "127.0.0.1", fetch: answer };
  try {
    return Bun.serve({ ...options, port });
  } catch (error) {
    if ((error as { code?: string }).code !== "EADDRINUSE") throw error;
    // Another repository has its own page open. Any free port will do.
    return Bun.serve({ ...options, port: 0 });
  }
}
