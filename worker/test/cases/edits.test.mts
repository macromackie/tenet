import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { applyEdits, applyTextEdit, EditError } from '../../cases/index.mts';
import { makeProject, readText } from '../sandbox/index.mts';

const SOURCE = 'const a = 1;\nconst b = 1;\nconst c = 2;\n';

function checkEditReplacesOneExactAnd(): void {
  const out = applyTextEdit({ current: SOURCE, edit: { find: 'const c = 2;', replace: 'const c = 3;' } });

  assert.equal(out, 'const a = 1;\nconst b = 1;\nconst c = 3;\n');
}

function checkSeveralMatchesNeedLineOr(): void {
  assert.throws(() => applyTextEdit({ current: SOURCE, edit: { find: '= 1;', replace: '= 9;' } }), /matched more than once \(lines L1, L2\)/v);

  const byLine = applyTextEdit({ current: SOURCE, edit: { find: '= 1;', line: 2, replace: '= 9;' } });
  const byOccurrence = applyTextEdit({ current: SOURCE, edit: { find: '= 1;', occurrence: 1, replace: '= 9;' } });

  assert.equal(byLine, 'const a = 1;\nconst b = 9;\nconst c = 2;\n');
  assert.equal(byOccurrence, 'const a = 9;\nconst b = 1;\nconst c = 2;\n');
  assert.throws(() => applyTextEdit({ current: SOURCE, edit: { find: '= 1;', occurrence: 3, replace: '' } }), /occurrence 3/v);
}

function checkCrlfAndLfAreBoth(): void {
  const crlf = 'one\r\ntwo\r\nthree\r\n';
  const out = applyTextEdit({ current: crlf, edit: { find: 'one\ntwo\n', replace: 'uno\ndos\n' } });
  const back = applyTextEdit({ current: 'one\ntwo\n', edit: { find: 'one\r\ntwo', replace: 'x\r\ny' } });

  assert.equal(out, 'uno\r\ndos\r\nthree\r\n');
  assert.equal(back, 'x\ny\n');
}

function checkBlockThatDiffersOnlyIn(): void {
  const current = 'function f() {\n    if (x) {\n        return 1;\n    }\n}\n';
  const edit = { find: 'if (x) {\n  return 1;\n}', replace: 'if (x) {\n  return 2;\n}' };

  const applied = applyTextEdit({ current, edit });

  assert.equal(applied, 'function f() {\n    if (x) {\n      return 2;\n    }\n}\n');
}

/** Every file is shown, as in a view that leaves nothing out. */
function isNoFileShown(): boolean {
  return false;
}

function isEveryFileShown(): boolean {
  return true;
}

async function checkEditsApplyInOrderTo(context: TestContext): Promise<void> {
  const directory = await makeProject({ context, files: { 'src/a.ts': SOURCE } });

  const edits = [
    { find: 'const c = 2;', path: 'src/a.ts', replace: 'const c = 5;' },
    { find: 'const c = 5;', path: 'src/a.ts', replace: 'const c = 6;' },
  ];

  const [edited] = await applyEdits({ directory, edits, isShown: isEveryFileShown });

  assert.equal(edited?.text, 'const a = 1;\nconst b = 1;\nconst c = 6;\n');

  const failing = [{ find: 'const a', path: 'src/a.ts', replace: 'let a' }, { find: 'zzz', path: 'src/a.ts', replace: 'y' }];
  const pattern = /^edit 2 in "src\/a.ts": target "zzz" was not found/v;

  await assert.rejects(
    async () => await applyEdits({ directory, edits: failing, isShown: isEveryFileShown }),
    (error: unknown) => error instanceof EditError && error.index === 1 && pattern.test(error.message),
  );

  const kept = await readText({ path: 'src/a.ts', root: directory });

  assert.equal(kept, SOURCE);
}

async function checkEditMayNotLeaveIts(context: TestContext): Promise<void> {
  const directory = await makeProject({ context, files: { 'a.txt': 'x\n' } });

  await assert.rejects(async () => await applyEdits({ directory, edits: [{ find: 'x', path: '../a.txt', replace: 'y' }], isShown: isEveryFileShown }), /leaves the scope/v);
  await assert.rejects(async () => await applyEdits({ directory, edits: [{ find: 'x', path: 'b.txt', replace: 'y' }], isShown: isEveryFileShown }), /does not exist/v);
  await assert.rejects(async () => await applyEdits({ directory, edits: [{ find: 'x', path: 'a.txt', replace: 'y' }], isShown: isNoFileShown }), /does not exist/v);
}

void describe('edits', () => {
  // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
  void it('an edit replaces one exact and unique match', () => checkEditReplacesOneExactAnd());
  // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
  void it('several matches need line or occurrence, which pick one', () => checkSeveralMatchesNeedLineOr());
  // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
  void it('CRLF and LF are both handled', () => checkCrlfAndLfAreBoth());
  // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
  void it('a block that differs only in indentation is matched and reindented', () => checkBlockThatDiffersOnlyIn());
  // Clause (gate): The gate applies a case to a copy of the project and never changes the project itself.
  void it('edits apply in order to the texts of files under a folder, write nothing, and a failure names the edit', async (context) => await checkEditsApplyInOrderTo(context));
  // Clause (gate): The gate applies a case to a copy of the project and never changes the project itself.
  void it('an edit may not leave its folder or name a missing file', async (context) => await checkEditMayNotLeaveIts(context));
});
