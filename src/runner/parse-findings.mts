import { isAbsolute, posix, relative, sep } from 'node:path';
import { Option, Schema } from 'effect';
import { Finding } from '../protocol/index.mts';

const PREFIX = 'TENET_FINDING:';
const FindingLine = Schema.fromJsonString(Finding);
const decodeFinding = Schema.decodeUnknownOption(FindingLine, { onExcessProperty: 'error' });

/** Input of the finding parser. `root` is the project root, as the sandbox shows it. */
type ParseFindingsInput = Readonly<{ output: string; root: string }>;

type ParseLineInput = Readonly<{ line: string; root: string }>;
type ReadProjectPathInput = Readonly<{ path: string; root: string }>;

/** The path relative to the project root, or none when it leaves the project. */
function readProjectPath({ path, root }: ReadProjectPathInput): Option.Option<string> {
  const rel = relative(root, path).split(sep).join('/');
  const local = posix.normalize(rel);

  const isAbove = local === '..' || local.startsWith('../');
  const isNoFile = isAbsolute(local) || local === '.';

  if (isAbove || isNoFile) {
    return Option.none();
  }

  return Option.some(local);
}

function parseLine({ line, root }: ParseLineInput): Option.Option<Finding> {
  const trimmed = line.trim();

  if (!trimmed.startsWith(PREFIX)) {
    return Option.none();
  }

  const json = trimmed.slice(PREFIX.length);
  const parsed = decodeFinding(json);
  const decoded = Option.filter(parsed, (found) => found.line >= 1);

  return Option.flatMap(decoded, (finding) => {
    const absolute = posix.resolve(root, finding.path);
    const path = readProjectPath({ path: absolute, root });

    return Option.map(path, (local) => ({ ...finding, path: local }));
  });
}

/**
 * Read the `TENET_FINDING: {json}` lines of a check's output. A line whose JSON is not a finding, whose line is below
 * 1, or whose path leaves the project is dropped.
 */
export function parseFindings({ output, root }: ParseFindingsInput): readonly Finding[] {
  const lines = output.split('\n');

  return lines.flatMap((line) => {
    const finding = parseLine({ line, root });

    return Option.toArray(finding);
  });
}
