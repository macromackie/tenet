// Editors share the order of operations. Each language owns its patch format and sandbox.
import { changed, type Files } from "./cases.ts";

type Check = { ok: boolean; output: string };
export type Receipt<T = string> = { applied: string[]; error?: string; probe?: T };

export function receipt(
  step?: Receipt<string | Check> & {
    turn: { answer?: { probe: string; search?: string[] } };
  },
) {
  if (!step) return;
  const { applied, error, probe, turn } = step;
  return {
    applied,
    error,
    probe: typeof probe === "string" ? { ok: true, output: probe } : probe,
    script: turn.answer?.probe,
    searched: turn.answer?.search,
  };
}

type Turn<T> = {
  stopAt: number;
  script: string;
  edit: () => Files;
  examples: (updated: Files) => Promise<void>;
  probe: (updated: Files, script: string) => Promise<T>;
};

export async function applyTurn<T>(files: Files, step: Receipt<T>, turn: Turn<T>) {
  const { stopAt, script, edit, examples, probe } = turn;
  let updated;
  try {
    updated = edit();
  } catch (error) {
    step.error = `No edits applied: ${String(error).slice(0, 300)}`;
    return files;
  }
  step.applied = changed(files, updated);
  if (step.applied.length) await examples(updated);
  if (script.trim() && performance.now() < stopAt) {
    try {
      step.probe = await probe(updated, script);
    } catch (error) {
      step.error = `Probe failed: ${String(error).slice(0, 300)}`;
    }
  }
  return updated;
}
