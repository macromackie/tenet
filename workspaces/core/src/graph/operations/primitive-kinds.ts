import type { FileFacts } from "../syntax/file-schema.ts";
import type { OperationRef } from "../syntax/operation-schema.ts";

const primitives: readonly [OperationRef["kind"], RegExp][] = [
  ["eval", /^(?:eval|Function|builtins\.(?:eval|exec))$/u],
  ["dynamic-import", /^(?:import|require|__import__|importlib\.import_module|import_module)$/u],
  [
    "child-process",
    /^(?:child_process\.(?:exec(?:File)?|spawn)(?:Sync)?|child_process\.fork|Bun\.spawn(?:Sync)?|bun\.spawn(?:Sync)?|subprocess\.(?:run|Popen|call|check_call|check_output|getoutput|getstatusoutput)|os\.(?:system|popen|spawn\w+)|(?:std\.)?(?:process\.)?Command\.new)$/u,
  ],
  [
    "fs-write",
    /^(?:(?:std\.)?fs\.(?:promises\.)?(?:write\w*|appendFile|truncate|unlink|rename|rm|rmdir|mkdir|copyFile|createWriteStream|remove_file|create_dir_all)(?:Sync)?|(?:Bun|Deno)\.write\w*|(?:std\.fs\.)?File\.create|(?:\w+\.)*write_(?:text|bytes))$/u,
  ],
  [
    "network",
    /^(?:fetch|WebSocket|EventSource|axios|(?:axios|https?|net|requests|httpx|socket|urllib\.request|reqwest|ureq|(?:std\.net\.)?TcpStream)\.(?:get|post|put|delete|request|connect|send|urlopen|createConnection|socket|patch|head|options))$/u,
  ],
];

const prisma = /(?:^|\.)(?:\$?(?:query|execute)Raw(?:Unsafe)?|rawQuery|rawSql)$/u;
const rawDriver =
  /^(?:bun\.SQL|bun:sqlite|sqlite3?|better-sqlite3|pg|mysql2?|postgres|knex)(?:\.(?:Database(?:Sync)?|Client|Pool|Sql|SQL|TransactionSql|Knex|postgres))?\.(?:raw|exec)$/u;
const unsafeDriver =
  /^(?:postgres(?:\.(?:postgres|sql|Sql|SQL|TransactionSql))?|bun\.(?:SQL|sql)|(?:pg|mysql2?|knex)\.SQL)\.unsafe$/u;

type PrimitiveInput = {
  target: string;
  language: FileFacts["language"];
  origin: "local" | "global" | "import";
};

function rawSql({ target, language, origin }: PrimitiveInput) {
  if (language === "typescript") {
    if (origin === "global") return /^(?:sql|postgres|Bun\.(?:sql|SQL))\.unsafe$/u.test(target);
    return unsafeDriver.test(target) || rawDriver.test(target);
  }
  return /(?:^|\.)(?:db|database|sql|(?:bun:)?sqlite|pg|mysql2?|postgres|better-sqlite3|conn|connection|cursor|client|pool|knex|tx)\.(?:executescript|executemany|execute|query|raw|exec)$/iu.test(
    target,
  );
}

export function classify(input: PrimitiveInput): OperationRef["kind"] {
  const { target, origin, language } = input;
  if (prisma.test(target)) return "raw-sql";
  if (origin === "local") return "call";
  if (rawSql(input)) return "raw-sql";
  if (target === "exec" && language !== "typescript")
    return language === "python" ? "eval" : "raw-sql";
  return primitives.find(([, pattern]) => pattern.test(target))?.[0] ?? "call";
}
