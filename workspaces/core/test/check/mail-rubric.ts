import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CriterionId, Judgment } from "../../src/check/maintenance/criteria.ts";
import type { RubricPlan } from "../../src/check/maintenance/rubric-plan.ts";
import { start } from "../../src/check/maintenance/hotspots.ts";
import { counterpart, type Subject } from "../../src/check/maintenance/rubric-evidence.ts";

export function writeMail(root: string, fallback = false) {
  const send = "export function send(sent:boolean){if(sent)return 0;return 1}";
  const client = "import {send} from './mail'; export const count = send(true)";
  writeFileSync(join(root, "mail.ts"), send);
  writeFileSync(join(root, "client.ts"), fallback ? client + " || 1" : client);
}

export function writeTests(root: string) {
  const setup = "import {expect, test} from 'bun:test'; import {send} from './mail'; ";
  writeFileSync(
    join(root, "retry.test.ts"),
    setup + 'test("retry", () => expect(send(true)).toBe(0))',
  );
  writeFileSync(
    join(root, "first.test.ts"),
    setup + 'test("first", () => expect(send(false)).toBe(1))',
  );
}

export function mailSubject(criterion: Subject["criterion"], dir = ""): Subject {
  const mail = join(dir, "mail.ts");
  let subject = mail;
  let witness = join(dir, "client.ts");
  if (criterion === "policy-relevance") {
    subject = ".contracts/mail/CONTRACT.md";
    witness = mail;
  }
  if (criterion === "durable-test" || criterion === "test-resilience") {
    subject = join(dir, "retry.test.ts");
    witness = criterion === "durable-test" ? join(dir, "first.test.ts") : mail;
  }
  return {
    criterion,
    subject,
    facts: [],
    counterevidence: [],
    locations: [start(subject), { ...start(witness), role: counterpart[criterion] }],
  };
}

export const duplicate = {
  reason: "When a message was already sent, `if(sent)return 0` prevents counting it twice.",
  counterexample:
    "The fallback in `send(true) || 1` changes that zero to one and reports a duplicate.",
};

export const policyVote = {
  reason: "The clause `Only send once.` limits repeat deliveries of a message.",
  counterexample: "Without `if(sent)return 0`, a retry would count another delivery.",
};

export function resilience(value: 0 | 1) {
  if (value)
    return {
      reason: "The assertion `expect(send(true)).toBe(0)` checks the public delivery count.",
      counterexample: "Replacing `if(sent)return 0` with a ternary preserves that count.",
    };
  return {
    reason: "The retry test binds `toBe(0)` to a numeric representation of suppression.",
    counterexample:
      "Returning false instead of zero in `send` would still suppress repeats but fail the assertion.",
  };
}

function trendVote(criterion: CriterionId) {
  switch (criterion) {
    case "decision-owner":
      return { value: 0, ...duplicate } as const;
    case "durable-test":
      return {
        value: 1,
        reason: "The retry assertion `expect(send(true)).toBe(0)` catches duplicate deliveries.",
        counterexample:
          "Always returning one still passes `expect(send(false)).toBe(1)` for a first delivery.",
      } as const;
    case "policy-relevance":
      return { value: 1, ...policyVote } as const;
    default:
      throw new Error("Unexpected trend criterion " + criterion);
  }
}

export function votes(plan: RubricPlan): Judgment[] {
  return plan.tasks.map((task, i) => {
    const packet = plan.packets.find((p) => p.criterion === task.criterion);
    if (!packet) throw new Error("Missing packet for " + task.criterion);
    const refs = packet.excerpts.map((e) => e.ref);
    return {
      task: task.id,
      conversation: i + 1,
      entry: i + 1,
      submission: i + 1,
      answer: { kind: "judgment", refs, ...trendVote(task.criterion) },
    };
  });
}
