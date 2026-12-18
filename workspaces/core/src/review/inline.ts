import { Effect } from "effect";
import {
  problem,
  consultationId,
  operation,
  standardEvidence,
  validate,
  type Batch,
  type ChecklistDoc,
  type Consultation,
  type Evidence,
  type ReviewJob,
} from "../check/index.ts";
import { semanticStandard, type Side } from "../contracts/index.ts";
import { fingerprint, hunks } from "../snapshot/index.ts";
import { assignment } from "./challenge.ts";
import type { Call } from "./document.ts";
import { handle } from "./handles.ts";
import { redact } from "./errors.ts";
import { save } from "./results.ts";
import { envelope } from "./protocol.ts";
import { contents } from "./search-index.ts";
import { coverage, lines, numbered, selectLines, type Range } from "./ranges.ts";
import { requests, type Request } from "./excerpts.ts";
type Span = { start: number; end: number; changed: number[] };
const spans = Effect.fnUntraced(function* (job: ReviewJob, req: Request) {
  if (!req.change) return [{ start: 1, end: Infinity, changed: [] }];
  const { base, head } = job.project.revision;
  const after = req.change.after?.entry?.hash;
  const page = yield* hunks(req.change, (id) => (id === after ? head : base).bytes(id), null);
  return groupSpans(req.side, page.lines);
});
function groupSpans(side: Side, input: import("../snapshot/index.ts").DiffPage["lines"]) {
  const groups: Span[] = [];
  for (const line of input) {
    const n = side === "head" ? line.new : line.old;
    if (!n) continue;
    const prev = groups.at(-1);
    const group = prev && prev.end + 1 === n ? prev : { start: n, end: n, changed: [] };
    if (group !== prev) groups.push(group);
    group.end = n;
    if (line.op !== " ") group.changed.push(n);
  }
  return groups;
}
const excerpts = Effect.fnUntraced(function* (job: ReviewJob, req: Request) {
  const { side, path } = req;
  const view = job.project[side].snapshot;
  const source = view.projectedFile(path)?.hash;
  const raw = yield* contents(view, path);
  if (!source || !raw) return [];
  const data = lines(raw);
  const groups = yield* spans(job, req).pipe(Effect.catch(() => Effect.succeed([])));
  return groups.flatMap(({ start, end, changed }) => {
    const { ranges, gaps } = selectLines(data, path, source, start, end);
    if (gaps.length) return [];
    return ranges.filter((r) => r.text.trim()).map((range) => ({ range, changed }));
  });
});

function identity(doc: ChecklistDoc, b: Batch) {
  return {
    run: doc.run,
    plan: doc.plan,
    conversation: b.conversation,
    task: b.task,
    owner: b.task,
    call: "assignment/" + b.id,
    assignment: b.id,
  };
}
type Excerpt = { req: Request; range: Range; id: string };
const mint = Effect.fnUntraced(function* (c: Call, b: Batch, { req, range, id }: Excerpt) {
  const { kind, side, path, rules } = req;
  const { source, location, text } = range;
  const claims = b.parts
    .filter((p) => rules.some((r) => r.id === p.claim))
    .map(({ claim, attempt }) => ({ claim, attempt }));
  const body = {
    ...identity(c.doc, b),
    claims,
    kind,
    side,
    path,
    source,
    nestedTask: null,
    innerCall: null,
    domain: fingerprint([kind, side, path, source]),
    request: fingerprint(location),
    artifact: yield* save(c, { data: { path }, ranges: [range], gaps: [] }),
    outcome: "complete" as const,
  };
  const consultation: Consultation = { ...body, id: consultationId(body) };
  const evidence: Evidence[] = [];
  for (const part of claims.slice(0, 1)) {
    const rule = rules.find((r) => r.id === part.claim);
    if (!rule) continue;
    evidence.push({
      id,
      ...part,
      cell: rule.cell,
      side,
      source,
      location,
      kind,
      conversation: b.conversation,
      task: b.task,
      call: body.call,
      consultation: consultation.id,
      origin: null,
      receipt: null,
      excerpt: yield* c.job.store.put(new TextEncoder().encode(text)),
      truncated: false,
      range: coverage(range, 0, text.length),
    });
  }
  return { consultation, evidence };
});

const adopted = Effect.fnUntraced(function* (job: ReviewJob, b: Batch) {
  const standards = [];
  for (const part of b.parts) {
    const rule = job.plan.claims.find((r) => r.id === part.claim);
    if (!rule || !semanticStandard(rule)) continue;
    const standard = yield* standardEvidence(
      job.project,
      rule,
      rule.cell.startsWith("head/") ? "head" : "base",
    );
    if (standard) standards.push(standard);
  }
  return standards;
});
const fallback = Effect.fnUntraced(function* (job: ReviewJob, doc: ChecklistDoc, b: Batch) {
  const header = assignment(job, doc, b);
  const content = redact(JSON.stringify(header));
  if (Buffer.byteLength(content) <= 16384) return content;
  const work = header.work.map((p) => p && { ...p, subjects: [], policyPaths: [], tools: [] });
  const compact = redact(JSON.stringify({ ...header, spans: [], work }));
  if (Buffer.byteLength(compact) > 16384) return yield* problem("Split this oversized assignment");
  return compact;
});
function policyRefs(work: ReturnType<typeof assignment>["work"], claims: string[], side: Side) {
  return work.flatMap((part) =>
    part?.requiredPolicyRefs && claims.includes(part.claim) ? [part.requiredPolicyRefs[side]] : [],
  );
}
const packet = Effect.fnUntraced(function* (c: Call, b: Batch) {
  const { job, doc } = c;
  const header = assignment(job, doc, b);
  const items: object[] = [];
  const standards = yield* adopted(job, b);
  const refs: string[] = [];
  const data = { ...header, items, standards };
  const entries: Excerpt[] = [];
  let budget = 15360 - Buffer.byteLength(envelope(data, refs));
  for (const req of (yield* requests(job, b)).slice(0, 32)) {
    if (budget < 256) break;
    const { kind, side, rules } = req;
    const claims = rules.map((r) => handle(job.plan.claims, r.id));
    for (const { range, changed } of yield* excerpts(job, req)) {
      const id = "E0" + b.task + String(entries.length).padStart(4, "0");
      const item = {
        ref: id,
        claims,
        kind,
        side,
        changed,
        location: range.location,
        text: numbered(range),
      };
      const raw = JSON.stringify(item);
      const required = kind === "policy" ? policyRefs(header.work, claims, side) : [];
      const cost = Buffer.byteLength(raw) + (required.length + 1) * (id.length + 5);
      if (cost > Math.min(budget, 6144) || redact(raw) !== raw) continue;
      budget -= cost;
      for (const ids of required) ids.push(id);
      items.push(item);
      refs.push(id);
      entries.push({ req, range, id });
    }
  }
  const content = envelope(data, refs);
  if (Buffer.byteLength(content) > 16384 || redact(content) !== content)
    return { content: yield* fallback(job, doc, b), entries: [], refs: [] };
  return { content, entries, refs };
});

export const inline = Effect.fn("tenet.review.assignment")(function* (c: Call, b: Batch) {
  const { content, entries, refs } = yield* packet(c, b);
  if (!entries.length) return { content };
  const saved = yield* Effect.forEach(entries, (entry) => mint(c, b, entry), { concurrency: 4 });
  const consultations = saved.map((s) => s.consultation);
  const evidence = saved.flatMap((s) => s.evidence);
  const delivery = {
    ...identity(c.doc, b),
    producer: "assignment",
    handle: null,
    cursor: null,
    refs,
    consultations: consultations.map((q) => q.id),
    request: fingerprint(b.parts),
    text: yield* c.job.store.put(new TextEncoder().encode(content)),
  };
  const op = operation(
    c.doc.run,
    {
      actor: b.role,
      conversation: b.conversation,
      task: b.task,
      callId: delivery.call,
      atMs: c.api.now(),
      step: "assignment",
    },
    { kind: "observe", delivery, evidence, consultations },
  );
  const { job, doc } = c;
  return { content, op: yield* validate(job.project, job.plan, doc, op, job.store.get) };
});
