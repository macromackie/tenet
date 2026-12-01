/** Tests of writing shadow rewrites without the original body. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { writeShadows } from '../../../lead/index.mts';
import type { Tool } from '../../../protocol/index.mts';
import { buildFakeAgent, buildReadTool, buildSubmitted } from '../find/index.mts';
import { SHADOW_CONTRACT, SHADOW_PIECE } from './shadow-scene.mts';

const BODY = 'return Math.ceil(value);';
const SIGNATURE = '/** Rounds a refund down to whole cents. */\nexport function floorCents(value: number): number;';
const VERSION = { code: 'export const floorCents = (value) => Math.floor(value);', inputs: 'export default () => [[1.5]];' };
const SUBMITTED = buildSubmitted({ submitted: VERSION });
const ROOT = '/no/such/project';

/** Clause: a-shadow-rewrite-is-written-without-the-original-body (each job sees the contract and the signature, never the body). */
async function checkMessagesHoldNoBody(): Promise<void> {
  const { inputs, runAgent } = buildFakeAgent({ outcomes: [SUBMITTED, SUBMITTED, { costUsd: 0.5, failed: { kind: 'budget', message: 'spent' } }] });
  const { read } = buildReadTool();
  const shadows = await writeShadows({ contract: SHADOW_CONTRACT, model: 'lead/model', piece: SHADOW_PIECE, read, root: ROOT, runAgent, signature: SIGNATURE });
  const shape = inputs.map((input) => [input.role, input.fork, input.job, input.message.includes(SIGNATURE), input.message.includes(BODY)]);

  assert.deepEqual(shape, [['lead', true, 'shadow-1', true, false], ['lead', true, 'shadow-2', true, false], ['lead', true, 'shadow-3', true, false]]);
  assert.deepEqual(shadows, { costUsd: 0.52, failures: ['budget: spent'], kind: 'written', versions: [VERSION, VERSION] });
}

/** Clause: a-shadow-rewrite-is-written-without-the-original-body (the read tool refuses the piece's own file and any search). */
async function checkReadOfPieceRefused(): Promise<void> {
  const { inputs, runAgent } = buildFakeAgent({ outcomes: [SUBMITTED, SUBMITTED] });
  const { calls, read } = buildReadTool();

  await writeShadows({ contract: SHADOW_CONTRACT, count: 2, model: 'm', piece: SHADOW_PIECE, read, root: ROOT, runAgent, signature: SIGNATURE });

  const tools: readonly Tool[] = inputs.at(0)?.tools ?? [];
  const [guarded] = tools;
  const other = await guarded?.execute({ arguments: { path: 'src/types.mts' } });

  await assert.rejects(async () => await guarded?.execute({ arguments: { path: './src//floor.mts' } }), /is the piece being rewritten/v);
  await assert.rejects(async () => await guarded?.execute({ arguments: { pattern: 'Math' } }), /search is off/v);
  assert.deepEqual([tools.length, guarded?.name, other, calls], [1, 'read', 'file text', [{ path: 'src/types.mts' }]]);
}

/** A boundary piece gets no shadow, and no job runs. */
async function checkBoundarySkipped(): Promise<void> {
  const { inputs, runAgent } = buildFakeAgent({ outcomes: [] });
  const { read } = buildReadTool();
  const shadows = await writeShadows({ contract: SHADOW_CONTRACT, model: 'm', piece: { ...SHADOW_PIECE, kind: 'boundary' }, read, root: ROOT, runAgent, signature: SIGNATURE });

  assert.deepEqual([shadows.kind, inputs.length], ['skipped', 0]);
}

void describe('lead writeShadows', () => {
  void it('builds every message from the contract and the signature, never the body', async () => await checkMessagesHoldNoBody());
  void it('refuses a read of the piece\'s own file and any search', async () => await checkReadOfPieceRefused());
  void it('skips a piece that is not a function or machine', async () => await checkBoundarySkipped());
});
