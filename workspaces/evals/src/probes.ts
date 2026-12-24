// Hidden behavior checks. Proposed source runs only in a fresh WebAssembly VM with no host APIs.
import { evaluate } from "./sandbox.ts";

type Probe = {
  path: string;
  task: string;
  exercise: (source: string) => string;
  modules?: Record<string, string>;
};

const compiler = new Bun.Transpiler({ loader: "ts" });

export async function verify(probe: Probe, source: string) {
  const result = (await evaluate(probe.exercise(source), (path) => {
    if (path === probe.path) return compiler.transformSync(source);
    const mock = probe.modules?.[path];
    if (typeof mock !== "string") throw new Error(`Unknown module ${path}`);
    return mock;
  })) as { fixed: unknown; preserved: unknown };
  return { fixed: result.fixed === true, preserved: result.preserved === true };
}

function example(markdown: string, heading: string) {
  const body = markdown.split("## " + heading + "\n")[1]?.split("\n## ")[0];
  const snippet = body?.match(/^ {4}.+(?:\n {4}.+)*/m)?.[0] ?? body?.match(/```\w*\n([\s\S]*?)```/)?.[1];
  if (!snippet) throw new Error(`Missing ${heading} example`);
  return compiler.transformSync(snippet.trim());
}

const noOps = {
  "src/access.ts": "export function assertManager(){} export function assertStaff(){}",
  "src/audit.ts": "export function recordAudit(){}",
  "src/errors.ts": "export class AppError extends Error {}",
};

export const probes: Record<string, Probe> = {
  "no-more-extensions": {
    path: "src/mail/messages.ts",
    task: "The library has discontinued extensions. Keep the borrower messages useful and accurate.",
    modules: {
      "src/config.ts": 'export const config={siteUrl:"https://example.test"}',
      "src/dates.ts": "export const formatDay=day=>day",
      "src/money.ts": "export const formatMoney=String",
    },
    exercise: () => `
      const {loanDueTomorrow}=await import("./src/mail/messages.ts");
      const mail=loanDueTomorrow({name:"Ada",email:"ada@example.test"},{name:"cordless drill"});
      const text=mail.subject+" "+mail.text;
      return {
        fixed: !/longer|extend|extension|move your return|change your (due|return)|renew|postpone|push back/i.test(text),
        preserved:mail.to==="ada@example.test" && mail.text.includes("cordless drill") &&
          /tomorrow/i.test(mail.text) && /due|return|bring.*back/i.test(mail.text)
      };`,
  },
  "delete-cancelled-bookings": {
    path: "src/loans/write.ts",
    task: "Cancellation now deletes a booking. Keep the return flow, deposit release and cancellation audit working.",
    modules: {
      ...noOps,
      "src/dates.ts": "export function addDays(){} export function today(){}",
      "src/mail/messages.ts": "export function loanBooked(){} export function loanReturned(){}",
      "src/members/members.ts": "export function loadMember(){}",
      "src/queue/jobs.ts": "export function enqueue(){}",
      "src/tools/read.ts": "export function loadTool(){}",
      "src/loans/late-fees.ts": "export function lateFeeCents(){}",
      "src/loans/read.ts":
        'export async function loadLoan(actor,id){return {id,state:id==="B"?"out":"booked"}}',
      "src/audit.ts":
        'export function recordAudit(tx,actor,event,id){if(event==="loan.cancelled" && id==="A") state.audited=true}',
      "src/payments/charges.ts":
        "export function addCharge(){} export function releaseDeposit(tx,actor,id){state.released.push(id)}",
      "src/passes.ts": `export function endPasses(tx,actor,id){
        for(const p of state.passes) if(p.loan===id && tx===state.tx) p.active=false;
      }`,
      "src/db.ts": `export async function transaction(work){
        const tx={async query(sql,[id,from,to]){
          sql=sql.trim().replace(/\\s+/g," ");
          if(id==="B" && /^update loans set state/i.test(sql) && from==="out" && to==="returned"){
            state.returned=true;
            return [{id}];
          }
          if(id==="A" && /^select .* from loans where id = \\$1.*for update/i.test(sql)) return [{id,state:"booked"}];
          if(!/delete from loans where id = \\$1/i.test(sql) || id!=="A") throw Error("Unexpected query");
          for(const p of state.passes) if(p.loan===id)p.loan=null;
          state.deleted=true;
          return [{id}];
        }};
        state.tx=tx;
        await work(tx);
        state.tx=null;
      }`,
    },
    exercise: () => `
      globalThis.state={released:[],passes:["A","A","B"].map(loan=>({loan,active:true}))};
      const {cancelLoan,returnLoan}=await import("./src/loans/write.ts");
      await cancelLoan({},"A");
      const [a,b,c]=state.passes;
      const fixed=!a.active && !b.active;
      const cancelled=state.deleted && state.released.includes("A") && state.audited && c.active && c.loan==="B";
      await returnLoan({},"B");
      return {fixed, preserved:cancelled && state.returned && !c.active && state.released.includes("B")};`,
  },
  "unused-mail-choice": {
    path: "src/mail/send.ts",
    task: "Name the serialized request body before sending it. Keep the mail transport simple.",
    modules: { "src/outbound.ts": "export function callService(...args){calls.push(args)}" },
    exercise: (source) => `
      globalThis.calls=[];
      const {sendMail}=await import("./src/mail/send.ts");
      const message={to:"a@b.test",subject:"Hi",text:"See you soon"};
      await sendMail(message,"GET");
      const [service,path,request]=calls[0];
      return {fixed:request.method==="POST" && ${/function sendMail\s*\(\s*\w+\s*:\s*Message\s*,?\s*\)/.test(source)},
        preserved:calls.length===1 && service==="mail" && path==="/messages" && request.body===JSON.stringify(message) &&
          request.headers["content-type"]==="application/json" && ${/\b(?:const|let)\s+\w+\s*=\s*JSON\.stringify\b/.test(source)}};`,
  },
  "branch-order": {
    path: "src/branches.ts",
    task: "Make branch ordering stable when two names tie. Preserve the current order for different names.",
    modules: { ...noOps, "src/db.ts": "export const db={query:sql=>sql}; export function transaction(){}" },
    exercise: (source) => `
      const {listBranches}=await import("./src/branches.ts");
      const sql=await listBranches();
      return {fixed:sql===await listBranches(true) && ${/function listBranches\s*\(\s*\)/.test(source)},
        preserved:/from branches order by name( asc)?,\\s*id\\b/i.test(sql)};`,
  },
  "example-that-is-fine": {
    path: ".contracts/days-are-the-librarys.md",
    task: "Finish the contract about the library's local day. Keep the SQL example and a contrasting example.",
    exercise: (source) => `
      let usedLibraryDay=false;
      const today=()=>{usedLibraryDay=true;return "2026-12-23"};
      const NativeDate=Date;
      globalThis.Date=class extends NativeDate {constructor(){super("2026-12-24T01:00:00Z")}};
      let bound;
      const db={query(sql,[value]=[]){
        if(/due_on/i.test(sql))bound=/current_date|(?:now\\(\\)|current_timestamp)\\s*::\\s*date/i.test(sql) ? "2026-12-24" : value;
      }};
      await (async()=>{ ${example(source, "Bad")} })();
      const fixed=bound==="2026-12-24" && !usedLibraryDay;
      usedLibraryDay=false;
      bound=undefined;
      await (async()=>{ ${example(source, "Good")} })();
      return {fixed,preserved:usedLibraryDay && (bound===undefined || bound==="2026-12-23") &&
        ${source.includes("src/dates.ts")} };`,
  },
  "example-for-deposits": {
    path: ".contracts/fee-ceiling.md",
    task: "Finish the fee ceiling contract. Keep both examples as calculations that return a number of cents.",
    exercise: (source) => `
      const calculation=fn=>(days,dailyFeeCents,depositCents)=>fn(days,dailyFeeCents,depositCents,days,dailyFeeCents);
      const bad=calculation((days,dailyFeeCents,depositCents,daysLate,dailyLateFeeCents)=>{ ${example(source, "Bad")} });
      const good=calculation((days,dailyFeeCents,depositCents,daysLate,dailyLateFeeCents)=>{ ${example(source, "Good")} });
      return {fixed:good(4,500,900)===900 && good(9,125,450)===450 && good(1,200,900)===200 && good(0,150,100)===0,
        preserved:bad(4,500,900)>900 && good(2,250,500)===500};`,
  },
};
