/** Writes a small project and builds the scripted model and event recorder a lead test runs against. */

import type { LeadPorts } from '../../../lead/index.mts';
import { recordEvents, type EventRecord } from './record-events.mts';
import { buildScriptedModel, type Plan, type ScriptedModel } from './scripted-model.mts';
import { writeProject } from './write-project.mts';

/** Input of `prepareRun`. `costUsd` is what each scripted job costs. */
export type PrepareRunInput = {
  readonly costUsd: number;
  readonly files: readonly (readonly [string, string])[];
  readonly plan: Plan;
};

/** The project root and its file paths, the ports of the lead, and the fake model and recorder behind them. */
export type PreparedRun = {
  readonly model: ScriptedModel;
  readonly ports: LeadPorts;
  readonly projectFiles: readonly string[];
  readonly record: EventRecord;
  readonly root: string;
};

/** Writes the project, then wires the ports to a scripted model and a recorder. */
export async function prepareRun({ costUsd, files, plan }: PrepareRunInput): Promise<PreparedRun> {
  const root = await writeProject({ files });
  const model = buildScriptedModel({ costUsd, plan });
  const record = recordEvents();
  const projectFiles = files.map(([path]) => path);
  const ports = { emit: record.emit, model: 'lead-model', runAgent: model.runAgent, tools: [] };

  return { model, ports, projectFiles, record, root };
}
