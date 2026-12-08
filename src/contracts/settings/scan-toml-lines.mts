/** Scanning `tenet.toml` for 1-based line numbers of tables, array entries, and keys. */
import { Option } from 'effect';
import { splitLines } from '../vocabulary/index.mts';

/** One TOML table or array-of-tables entry: its header line and the 1-based line of each key inside it. */
export type TomlSection = Readonly<{
  headerLine: number;
  keys: ReadonlyMap<string, number>;
}>;

/** Index of 1-based line numbers in a `tenet.toml` text. */
export type TomlIndex = Readonly<{
  arrays: ReadonlyMap<string, readonly TomlSection[]>;
  rootKeys: ReadonlyMap<string, number>;
  tables: ReadonlyMap<string, TomlSection>;
}>;

/** Input of `scanTomlLines`. */
type ScanTomlLinesInput = Readonly<{ text: string }>;

type ParsedToken =
  | Readonly<{ kind: 'array'; name: string }>
  | Readonly<{ key: string; kind: 'key' }>
  | Readonly<{ kind: 'table'; name: string }>;

type ActiveSection =
  | Readonly<{ kind: 'array'; name: string }>
  | Readonly<{ kind: 'root' }>
  | Readonly<{ kind: 'table'; name: string }>;

type ScanState = Readonly<{
  active: ActiveSection;
  arrays: ReadonlyMap<string, readonly TomlSection[]>;
  rootKeys: ReadonlyMap<string, number>;
  tables: ReadonlyMap<string, TomlSection>;
}>;

type ParseLineInput = Readonly<{ text: string }>;
type MatchHeaderInput = Readonly<{ trimmed: string }>;
type StepInput = Readonly<{ lineNumber: number; state: ScanState; token: ParsedToken }>;
type RecordKeyInput = Readonly<{ key: string; lineNumber: number; state: ScanState }>;
type RecordNamedKeyInput = Readonly<{ key: string; lineNumber: number; name: string; state: ScanState }>;
type SetKeyInput = Readonly<{ key: string; keys: ReadonlyMap<string, number>; lineNumber: number }>;
type OpenSectionInput = Readonly<{ lineNumber: number; name: string; state: ScanState }>;

const ARRAY_HEADER_PATTERN = /^\[\[\s*(?<name>[A-Za-z0-9_.\-]+)\s*\]\]/v;
const TABLE_HEADER_PATTERN = /^\[\s*(?<name>[A-Za-z0-9_.\-]+)\s*\]/v;
const KEY_ASSIGNMENT_PATTERN = /^(?<key>[A-Za-z0-9_\-]+)\s*=/v;

function matchHeader({ trimmed }: MatchHeaderInput): Option.Option<ParsedToken> {
  const arrayName = ARRAY_HEADER_PATTERN.exec(trimmed)?.groups?.['name'];

  if (arrayName !== undefined) {
    return Option.some({ kind: 'array', name: arrayName });
  }

  const tableName = TABLE_HEADER_PATTERN.exec(trimmed)?.groups?.['name'];

  if (tableName !== undefined) {
    return Option.some({ kind: 'table', name: tableName });
  }

  return Option.none();
}

function parseToken({ text }: ParseLineInput): Option.Option<ParsedToken> {
  const trimmed = text.trim();

  if (trimmed.length === 0 || trimmed.startsWith('#')) {
    return Option.none();
  }

  const header = matchHeader({ trimmed });

  if (Option.isSome(header)) {
    return header;
  }

  const key = KEY_ASSIGNMENT_PATTERN.exec(trimmed)?.groups?.['key'];

  if (key !== undefined) {
    return Option.some({ key, kind: 'key' });
  }

  return Option.none();
}

function addKeyIfMissing({ key, keys, lineNumber }: SetKeyInput): ReadonlyMap<string, number> {
  if (keys.has(key)) {
    return keys;
  }

  return new Map([...keys, [key, lineNumber]]);
}

function recordKeyInArray({ key, lineNumber, name, state }: RecordNamedKeyInput): ScanState {
  const list = state.arrays.get(name) ?? [];
  const last = list.at(-1);

  if (last === undefined) {
    return state;
  }

  const updatedKeys = addKeyIfMissing({ key, keys: last.keys, lineNumber });
  const updatedSection: TomlSection = { headerLine: last.headerLine, keys: updatedKeys };
  const updatedList = [...list.slice(0, -1), updatedSection];
  const nextArrays = new Map([...state.arrays, [name, updatedList]]);

  return { ...state, arrays: nextArrays };
}

function recordKeyInTable({ key, lineNumber, name, state }: RecordNamedKeyInput): ScanState {
  const existing = state.tables.get(name);

  if (existing === undefined) {
    return state;
  }

  const updatedKeys = addKeyIfMissing({ key, keys: existing.keys, lineNumber });
  const updatedSection: TomlSection = { headerLine: existing.headerLine, keys: updatedKeys };
  const nextTables = new Map([...state.tables, [name, updatedSection]]);

  return { ...state, tables: nextTables };
}

function recordKey({ key, lineNumber, state }: RecordKeyInput): ScanState {
  switch (state.active.kind) {
    case 'root': {
      const rootKeys = addKeyIfMissing({ key, keys: state.rootKeys, lineNumber });

      return { ...state, rootKeys };
    }
    case 'table': {
      return recordKeyInTable({ key, lineNumber, name: state.active.name, state });
    }
    case 'array': {
      return recordKeyInArray({ key, lineNumber, name: state.active.name, state });
    }
  }
}

function openArraySection({ lineNumber, name, state }: OpenSectionInput): ScanState {
  const emptyKeys = new Map<string, number>();
  const section: TomlSection = { headerLine: lineNumber, keys: emptyKeys };
  const existing = state.arrays.get(name) ?? [];
  const nextArrays = new Map([...state.arrays, [name, [...existing, section]]]);

  return { ...state, active: { kind: 'array', name }, arrays: nextArrays };
}

function openTableSection({ lineNumber, name, state }: OpenSectionInput): ScanState {
  if (state.tables.has(name)) {
    return { ...state, active: { kind: 'table', name } };
  }

  const emptyKeys = new Map<string, number>();
  const section: TomlSection = { headerLine: lineNumber, keys: emptyKeys };
  const nextTables = new Map([...state.tables, [name, section]]);

  return { ...state, active: { kind: 'table', name }, tables: nextTables };
}

function applyToken({ lineNumber, state, token }: StepInput): ScanState {
  switch (token.kind) {
    case 'array': {
      return openArraySection({ lineNumber, name: token.name, state });
    }
    case 'table': {
      return openTableSection({ lineNumber, name: token.name, state });
    }
    case 'key': {
      return recordKey({ key: token.key, lineNumber, state });
    }
  }
}

/** Scans TOML text and indexes 1-based line numbers for every table, array-of-tables entry, and key. */
export function scanTomlLines({ text }: ScanTomlLinesInput): TomlIndex {
  const emptyArrays = new Map<string, readonly TomlSection[]>();
  const emptyRootKeys = new Map<string, number>();
  const emptyTables = new Map<string, TomlSection>();

  let state: ScanState = {
    active: { kind: 'root' },
    arrays: emptyArrays,
    rootKeys: emptyRootKeys,
    tables: emptyTables,
  };

  for (const line of splitLines({ text })) {
    const token = parseToken({ text: line.text });

    if (Option.isSome(token)) {
      state = applyToken({ lineNumber: line.number, state, token: token.value });
    }
  }

  return { arrays: state.arrays, rootKeys: state.rootKeys, tables: state.tables };
}
