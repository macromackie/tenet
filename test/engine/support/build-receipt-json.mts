/** Building complete `.contracts/<name>/**` fixture files (document, cases, checks, receipt) with valid BLAKE3 hashes. */
import { Option } from 'effect';
import {
  type CheckEntry,
  deriveClauseId,
  type ExamResult,
  hashSet,
  hashText,
  type ReceiptEntry,
  type Source,
} from 'tenet/contracts';
import { buildContractDoc, type BuildContractDocInput, type ClauseSpec } from './build-contract-doc.mts';

/** Exam specification attached to one clause in `buildContractFiles`. */
type ExamSpec = Readonly<{
  passed?: boolean;
  receiptSentence?: string;
  settledBy: 'reading' | 'script';
  wrongCaught?: number;
  wrongTotal?: number;
}>;

/** One clause + optional exam/receipt specification for `buildContractFiles`. */
type ExaminedClauseSpec = Readonly<{
  checkPath?: string;
  exam?: ExamSpec;
  sentence: string;
  source?: Source;
}>;

/** Input of `buildContractFiles`. */
type BuildContractFilesInput = Readonly<{
  clauses: readonly ExaminedClauseSpec[];
  description?: string;
  directory?: string;
  governs: string | readonly string[];
  kind?: string;
  name: string;
  pack?: string;
}>;

type BuildCasesJsonInput = Readonly<{ clauseId: string }>;
type BuildResultsInput = Readonly<{ by: 'reading' | 'script'; wrongCaught: number; wrongTotal: number }>;
type CollectChecksInput = Readonly<{ clauses: readonly ExaminedClauseSpec[]; directory: string }>;
type CheckOutcomeInput = Readonly<{ isCaught: boolean }>;
type BuildChecksInput = Readonly<{ checkHashes: Readonly<Record<string, string>>; checkPath: Option.Option<string> }>;
type BuildSpecInput = Readonly<{ spec: ExaminedClauseSpec }>;

type BuildClauseArtifactsInput = Readonly<{
  checkHashes: Readonly<Record<string, string>>;
  directory: string;
  spec: ExaminedClauseSpec;
}>;

type BuildReceiptEntryInput = Readonly<{
  casesHash: string;
  checkHashes: Readonly<Record<string, string>>;
  exam: ExamSpec;
  spec: ExaminedClauseSpec;
}>;

type ClauseArtifact = Readonly<{
  casesFile?: readonly [string, string];
  entry?: readonly [string, ReceiptEntry];
}>;

type CollectedChecks = Readonly<{
  checkFiles: Readonly<Record<string, string>>;
  checkHashes: Readonly<Record<string, string>>;
}>;

type AssembleFilesInput = Readonly<{
  checkHashes: Readonly<Record<string, string>>;
  clauses: readonly ExaminedClauseSpec[];
  directory: string;
  doc: string;
  name: string;
}>;

function buildCasesJson({ clauseId }: BuildCasesJsonInput): string {
  const payload = {
    cases: [{ expected: 'violated', kind: 'bug', name: 'sample-bug', why: 'Sample failing case.' }],
    clause: clauseId,
    schema: 'tenet.cases/1',
  };

  return `${JSON.stringify(payload, null, 2)}\n`;
}

function pickResultState({ isCaught }: CheckOutcomeInput): readonly ('holds' | 'violated')[] {
  if (isCaught) {
    return ['violated'];
  }

  return ['holds'];
}

function buildExamResults({ by, wrongCaught, wrongTotal }: BuildResultsInput): readonly ExamResult[] {
  const results: ExamResult[] = [];

  for (let index = 0; index < wrongTotal; index += 1) {
    const got = pickResultState({ isCaught: index < wrongCaught });
    const label = String(index + 1);

    results.push({ by, case: `bug-${label}`, expected: 'violated', got });
  }

  return results;
}

const CHECK_SCRIPT_BODY = '#!/bin/sh\nexit 0\n';

function unpackCheckPath({ spec }: BuildSpecInput): readonly string[] {
  if (spec.checkPath === undefined) {
    return [];
  }

  return [spec.checkPath];
}

function collectCheckFiles({ clauses, directory }: CollectChecksInput): CollectedChecks {
  const checkHash = hashText({ text: CHECK_SCRIPT_BODY });
  const paths = clauses.flatMap((spec) => unpackCheckPath({ spec }));
  const fileEntries = paths.map((checkPath) => [`${directory}/assets/${checkPath}`, CHECK_SCRIPT_BODY] as const);
  const hashEntries = paths.map((checkPath) => [checkPath, checkHash] as const);
  // ast-grep-ignore: object-from-entries-typescript -- Fixture map keys are relative file paths.
  const checkFiles = Object.fromEntries(fileEntries);
  // ast-grep-ignore: object-from-entries-typescript -- CheckEntry.files is a plain object mapping asset paths to hashes.
  const checkHashes = Object.fromEntries(hashEntries);

  return { checkFiles, checkHashes };
}

type AttachDocFieldInput = Readonly<{
  base: BuildContractDocInput;
  key: 'description' | 'kind' | 'pack';
  value: Option.Option<string>;
}>;

function attachDocField({ base, key, value }: AttachDocFieldInput): BuildContractDocInput {
  if (Option.isNone(value)) {
    return base;
  }

  return { ...base, [key]: value.value };
}

function buildCheckEntries({ checkHashes, checkPath }: BuildChecksInput): readonly CheckEntry[] {
  if (Option.isNone(checkPath)) {
    return [];
  }

  return [{ files: checkHashes, run: ['sh', checkPath.value] }];
}

function buildReceiptEntry({ casesHash, checkHashes, exam, spec }: BuildReceiptEntryInput): ReceiptEntry {
  const sentenceForHash = exam.receiptSentence ?? spec.sentence;
  const wrongTotal = exam.wrongTotal ?? 1;
  const wrongCaught = exam.wrongCaught ?? wrongTotal;
  const results = buildExamResults({ by: exam.settledBy, wrongCaught, wrongTotal });
  const checkPath = Option.fromUndefinedOr(spec.checkPath);
  const checks = buildCheckEntries({ checkHashes, checkPath });

  return {
    checks,
    exam: { cases: casesHash, examiner: 'test/examiner', keeper: 'test/keeper', passed: exam.passed ?? true, results },
    sentence: hashText({ text: sentenceForHash }),
    settled_by: exam.settledBy,
  };
}

function buildClauseReceipt({ checkHashes, directory, spec }: BuildClauseArtifactsInput): ClauseArtifact {
  if (spec.exam === undefined) {
    return {};
  }

  const clauseId = deriveClauseId({ sentence: spec.sentence });
  const casesJson = buildCasesJson({ clauseId });
  const casesFileHash = hashText({ text: casesJson });
  const casesHashes = new Map([[`cases/${clauseId}.json`, casesFileHash]]);
  const casesHash = hashSet({ hashes: casesHashes });
  const entry = buildReceiptEntry({ casesHash, checkHashes, exam: spec.exam, spec });

  return { casesFile: [`${directory}/assets/cases/${clauseId}.json`, casesJson], entry: [clauseId, entry] };
}

function convertClauseSpec({ spec }: BuildSpecInput): ClauseSpec {
  if (spec.source === undefined) {
    return { sentence: spec.sentence };
  }

  return { sentence: spec.sentence, source: spec.source };
}

function buildDocInput(input: BuildContractFilesInput): BuildContractDocInput {
  const clauseSpecs = input.clauses.map((spec) => convertClauseSpec({ spec }));
  const base: BuildContractDocInput = { clauses: clauseSpecs, governs: input.governs, name: input.name };
  const descOption = Option.fromUndefinedOr(input.description);
  const kindOption = Option.fromUndefinedOr(input.kind);
  const packOption = Option.fromUndefinedOr(input.pack);
  const withDesc = attachDocField({ base, key: 'description', value: descOption });
  const withKind = attachDocField({ base: withDesc, key: 'kind', value: kindOption });

  return attachDocField({ base: withKind, key: 'pack', value: packOption });
}

type BuildReceiptFileInput = Readonly<{
  directory: string;
  name: string;
  receiptEntries: readonly (readonly [string, ReceiptEntry])[];
}>;

function buildReceiptFileEntries({ directory, name, receiptEntries }: BuildReceiptFileInput): readonly (readonly [string, string])[] {
  if (receiptEntries.length === 0) {
    return [];
  }

  // ast-grep-ignore: object-from-entries-typescript -- Receipt.clauses is a plain object.
  const clausesObj = Object.fromEntries(receiptEntries);
  const receiptJson = `${JSON.stringify({ clauses: clausesObj, contract: name, schema: 'tenet.receipt/1' }, null, 2)}\n`;

  return [[`${directory}/assets/receipt.json`, receiptJson]];
}

type UnpackArtifactInput = Readonly<{ artifact: ClauseArtifact }>;

function unpackCasesFile({ artifact }: UnpackArtifactInput): readonly (readonly [string, string])[] {
  if (artifact.casesFile === undefined) {
    return [];
  }

  return [artifact.casesFile];
}

function unpackEntry({ artifact }: UnpackArtifactInput): readonly (readonly [string, ReceiptEntry])[] {
  if (artifact.entry === undefined) {
    return [];
  }

  return [artifact.entry];
}

function collectContractArtifacts({
  checkHashes,
  clauses,
  directory,
  doc,
  name,
}: AssembleFilesInput): Readonly<Record<string, string>> {
  const built = clauses.map((spec) => buildClauseReceipt({ checkHashes, directory, spec }));
  const casesFiles = built.flatMap((artifact) => unpackCasesFile({ artifact }));
  const receiptEntries = built.flatMap((artifact) => unpackEntry({ artifact }));
  const receiptFiles = buildReceiptFileEntries({ directory, name, receiptEntries });
  const allEntries: readonly (readonly [string, string])[] = [[`${directory}/CONTRACT.md`, doc], ...casesFiles, ...receiptFiles];

  // ast-grep-ignore: object-from-entries-typescript -- Test fixture maps paths to file contents.
  return Object.fromEntries(allEntries);
}

/** Builds a project file map for one contract, its cases, check scripts, and valid `assets/receipt.json`. */
export function buildContractFiles(input: BuildContractFilesInput): Readonly<Record<string, string>> {
  const { clauses, directory = `.contracts/${input.name}`, name } = input;
  const docInput = buildDocInput(input);
  const doc = buildContractDoc(docInput);
  const { checkFiles, checkHashes } = collectCheckFiles({ clauses, directory });
  const builtFiles = collectContractArtifacts({ checkHashes, clauses, directory, doc, name });

  return { ...checkFiles, ...builtFiles };
}
