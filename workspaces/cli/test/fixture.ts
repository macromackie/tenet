// A small repository, and a model that answers from a script.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { plan } from "../src/plan.ts";
import { checkChange, type Report } from "../src/check.ts";
import { loadContracts } from "../src/contracts.ts";
import { freeze } from "../src/git.ts";
import { Memory, tenetFolder } from "../src/memory.ts";
import { MODELS } from "../src/reviewer.ts";

export const contract = (title: string, text = "Do it this way.") =>
  `---\napplies: "src/**"\n---\n\n# ${title}\n\n${text}\n\n## Bad\n\nAnything else.\n`;

/** Two files and a contract that governs them. */
export const FILES = {
  "src/a.ts": "export const first = 1;\n",
  "src/b.ts": "export const second = 2;\n",
  ".contracts/names.md": contract("Names say what a thing is"),
};

export class Repository {
  readonly root = mkdtempSync(join(tmpdir(), "tenet-test-"));

  constructor(files: Record<string, string>) {
    this.git("init", "-q", "-b", "main");
    this.write(files);
    this.commit("base");
    this.git("checkout", "-q", "-b", "change");
  }
  git(...args: string[]): string {
    const identity = ["-c", "user.name=test", "-c", "user.email=test@example.com"];
    const { success, stdout, stderr } = Bun.spawnSync(["git", "-C", this.root, ...identity, ...args]);
    if (!success) throw new Error(stderr.toString());
    return stdout.toString();
  }
  write(files: Record<string, string | null>) {
    for (const [path, text] of Object.entries(files)) {
      const file = join(this.root, path);
      if (text === null) rmSync(file);
      else {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, text);
      }
    }
  }
  commit(message: string) {
    this.git("add", "-A");
    this.git("commit", "-q", "-m", message);
  }

  /** Edits the main branch and puts the change, which has no commits of its own, on top of that. */
  moveMain(files: Record<string, string>) {
    this.git("stash", "-q");
    this.git("checkout", "-q", "main");
    this.write(files);
    this.commit("elsewhere");
    this.git("checkout", "-q", "change");
    this.git("reset", "-q", "--hard", "main");
    this.git("stash", "pop", "-q");
  }

  /** One run of Tenet, with every request answered by `model`. Without one there is no key either. */
  async check(model: Script | undefined, options: { reply?: string; stopAfter?: number } = {}): Promise<Run> {
    if (model) process.env.OPENROUTER_API_KEY = "test";
    else delete process.env.OPENROUTER_API_KEY;
    const { provider, asked } = answering(model);

    using snapshot = freeze(this.root);
    const folder = tenetFolder(this.root);
    const memory = new Memory(folder, "change");
    const report = await checkChange(
      { plan: plan(snapshot, loadContracts(snapshot), []), memory, folder },
      {
        stopAt: performance.now() + (options.stopAfter ?? 20_000),
        reply: options.reply,
        provider,
      },
    );
    return {
      report,
      memory,
      asked,
      broken: report.results.filter((one) => one.result === "broken").map((one) => one.id),
    };
  }
  [Symbol.dispose]() {
    rmSync(this.root, { recursive: true, force: true });
  }
}

/** A provider that answers every request from a script, and the role of everyone who asked. */
export function answering(model: Script | undefined) {
  const asked: string[] = [];
  const faux = fauxProvider({
    provider: "openrouter",
    models: [...new Set(Object.values(MODELS).map(({ modelId }) => modelId))].map((id) => ({
      id,
      reasoning: true,
    })),
  });
  const respond = async (context: unknown, options?: { signal?: AbortSignal }) => {
    const transcript = JSON.stringify(context);
    const role = roleOf(transcript);
    asked.push(role);
    const stopped = new Promise((_resolve, reject) => {
      options?.signal?.addEventListener("abort", () => reject(new Error("stopped")));
    });
    const time = asked.filter((one) => one === role).length;
    const said = await Promise.race([model?.[role]?.(transcript, time), stopped]);
    const answer = role === "check" && !Array.isArray(said) ? forEach(transcript, said) : said;
    const call = Array.isArray(answer) ? answer : ["verdict", answer ?? KEPT[role]];
    const [tool, args] = call as [string, Record<string, string>];
    return fauxAssistantMessage(fauxToolCall(tool, args), { stopReason: "toolUse" });
  };
  faux.setResponses(Array.from({ length: 200 }, () => respond));
  return { provider: faux.provider, asked };
}

export type Run = { report: Report; memory: Memory; asked: string[]; broken: string[] };
type Role = "review" | "check" | "arrange" | "hear" | "compare" | "examples";
/** Gives each role's answer, or [tool, arguments] to look something up first. The number counts requests to that role. */
type Script = { [R in Role]?: (transcript: string, time: number) => unknown };

/** The checker says the same about every finding. When a test does not care, new findings stand and reasons are accepted. */
function forEach(transcript: string, said: unknown) {
  const numbers = new Set([...transcript.matchAll(/# Finding (\d+)/g)].map(([, number]) => Number(number)));
  const stands = !transcript.includes("The author's reason: ");
  const usual = {
    stands,
    checked: true,
    why: "The code does this.",
    ...(stands ? { doneWhen: "It is right." } : {}),
  };
  return { findings: [...numbers].map((number) => ({ number, ...usual, ...(said as object) })) };
}

/** What each role says when a test does not care. */
const KEPT: Record<Role, unknown> = {
  review: { problems: [] },
  check: {},
  arrange: { groups: [] },
  hear: { reasons: [], answer: "" },
  compare: { clashes: [] },
  examples: { examples: [{ number: 1, breaks: true, why: "The rule says so." }] },
};

function roleOf(transcript: string): Role {
  if (transcript.includes("You review one change")) return "review";
  if (transcript.includes("by trying to disprove it")) return "check";
  if (transcript.includes("You put their findings together")) return "arrange";
  if (transcript.includes("You speak for the reviewers")) return "hear";
  if (transcript.includes("examples in no particular order")) return "examples";
  return "compare";
}

export const problem = (path: string, quote: string) => ({
  path,
  quote,
  problem: `${quote} is wrong.`,
  doneWhen: "It is right.",
});
