import { expect } from "bun:test";
import { fixture, effectTest } from "../fixture.ts";
import { config, headProbe } from "./probe.ts";

effectTest(
  "SQLite callback signatures identify each raw execution and exclude unrelated receivers",
  function* () {
    const root = yield* fixture({
      "tenet.toml": config("universal@2"),
      "store.ts": `import type {DatabaseSync as DB} from "node:sqlite";
     export class Store {
       access<T>(write:boolean, schema:string, query:(db:DB)=>T){return query(this.db)}
       match(query:(pattern:RegExp)=>void){query(/abc/)}
     }`,
      "app.ts": `import { Store } from "./store";
     export class App {
       readonly #db: Store;
       constructor(){this.#db=new Store()}
       clear(){return this.#db.access(true,schema,db=>{
         db.prepare("SELECT 1").get();
         db.exec("DELETE FROM requests");
       })}
       forget(){return this.#db.access(true,schema,connection=>{
         if (changed) connection.exec("DELETE FROM requests");
       })}
       test(){this.#db.match(db=>db.exec("DELETE FROM requests"))}
     }`,
    });
    const { receipt } = yield* headProbe(root, "universal@2#hazard-discovery", "all");
    expect(
      receipt.diagnostics.map((d) => d.location?.line).sort((a, b) => (a ?? 0) - (b ?? 0)),
    ).toEqual([7, 10]);
    for (const d of receipt.diagnostics) expect(d.observed).toContain("sqlite.DatabaseSync.exec");
  },
);

effectTest(
  "local callback signatures carry SQLite through an alias but respect shadows",
  function* () {
    const root = yield* fixture({
      "tenet.toml": config("universal@2"),
      "app.ts": `import type {DatabaseSync} from "node:sqlite";
      function access(query:(db:DatabaseSync)=>void){query(database)}
      access(connection=>{
        const db=connection;
        db.exec("DELETE FROM requests");
        {const db=/abc/;db.exec("DELETE FROM requests")}
      });`,
    });
    const { receipt } = yield* headProbe(root, "universal@2#hazard-discovery", "all");
    expect(receipt.diagnostics.map((d) => d.location?.line)).toEqual([5]);
  },
);
