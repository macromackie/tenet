/** Parsing `tenet.toml` text into the pack and exemption config that pack sync reads. */
import { Option } from 'effect';
import { CONFIG_FILE, NOT_FOUND } from '../constants.mts';
import type { PackConfig, PackExempt, SyncConfig } from '../types.mts';
import { joinTomlArray } from './join-toml-array.mts';
import { parseTomlStringArray } from './parse-toml-array.mts';
import { parseTomlString } from './parse-toml-string.mts';
import { stripTomlComment } from './strip-toml-comment.mts';

const DOUBLE_BRACKET = 2;
const WHITESPACE = /\s+/gv;
const HEADER_QUOTES = /[\s"']+/gv;
const PACK_EXEMPT_KEYS: ReadonlySet<string> = new Set(['contract', 'path', 'reason']);

/** Input of `parseSyncConfig`. */
type ParseSyncConfigInput = { readonly text: string };

type DraftExempt = {
  readonly contract?: string;
  readonly path?: string;
  readonly reason?: string;
};

type ConfigState = {
  readonly exempt: readonly string[];
  readonly hasPackSection: boolean;
  readonly packExempt: readonly DraftExempt[];
  readonly section: string;
  readonly uses: Option.Option<readonly string[]>;
};

type RawInput = { readonly raw: string };
type DraftListInput = { readonly raw: readonly DraftExempt[] };
type SectionInput = { readonly line: string; readonly state: ConfigState };
type UpdateExemptInput = { readonly entry: DraftExempt; readonly key: string; readonly value: string };
type ApplyLineInput = { readonly key: string; readonly state: ConfigState; readonly value: string };
type StepInput = { readonly index: number; readonly lines: readonly string[]; readonly state: ConfigState };
type StepKeyValueInput = StepInput & { readonly line: string };
type BuildInput = { readonly state: ConfigState };

/** Parse `use = "a@1"` or `use = ["a@1", "b@1"]`. */
function readUseValue({ raw }: RawInput): readonly string[] {
  const trimmed = raw.trim();

  if (trimmed.startsWith('[')) {
    return parseTomlStringArray({ path: CONFIG_FILE, raw: trimmed });
  }

  const single = parseTomlString({ path: CONFIG_FILE, raw: trimmed });

  return [single];
}

/** Convert accumulated draft `[[pack.exempt]]` records into typed entries. */
function buildPackExempt({ raw }: DraftListInput): readonly PackExempt[] {
  return raw.map((entry) => {
    const path = entry.path ?? '';
    const reason = entry.reason ?? '';

    if (entry.contract === undefined) {
      return { path, reason };
    }

    return { contract: entry.contract, path, reason };
  });
}

/** Return updated `ConfigState` if `line` opens a `[section]` or `[[section]]` header. */
function readSectionHeader({ line, state }: SectionInput): Option.Option<ConfigState> {
  if (line.startsWith('[[') && line.endsWith(']]')) {
    const section = line.slice(DOUBLE_BRACKET, -DOUBLE_BRACKET).replaceAll(WHITESPACE, '');

    if (section === 'pack.exempt') {
      return Option.some({ ...state, hasPackSection: true, packExempt: [...state.packExempt, {}], section });
    }

    return Option.some({ ...state, section });
  }

  if (line.startsWith('[') && line.endsWith(']')) {
    const section = line.slice(1, -1).replaceAll(HEADER_QUOTES, '');
    const hasPackSection = state.hasPackSection || section === 'pack';

    return Option.some({ ...state, hasPackSection, section });
  }

  return Option.none();
}

/** Return a copy of `entry` with one string field updated. */
function updateDraftExempt({ entry, key, value }: UpdateExemptInput): DraftExempt {
  const parsed = parseTomlString({ path: CONFIG_FILE, raw: value });

  switch (key) {
    case 'path': {
      return { ...entry, path: parsed };
    }
    case 'reason': {
      return { ...entry, reason: parsed };
    }
    case 'contract': {
      return { ...entry, contract: parsed };
    }
    default: {
      return entry;
    }
  }
}

/** Update the last `[[pack.exempt]]` draft entry in `state`. */
function applyPackExemptLine({ key, state, value }: ApplyLineInput): ConfigState {
  const current = state.packExempt.at(NOT_FOUND);

  if (current === undefined) {
    return state;
  }

  const updated = updateDraftExempt({ entry: current, key, value });
  const head = state.packExempt.slice(0, NOT_FOUND);

  return { ...state, packExempt: [...head, updated] };
}

/** Apply one `key = value` line to `state` according to the active section. */
function applyConfigLine({ key, state, value }: ApplyLineInput): ConfigState {
  if (state.section === 'pack' && key === 'use') {
    const uses = readUseValue({ raw: value });

    return { ...state, uses: Option.some(uses) };
  }

  if (state.section === 'exempt' && key === 'path') {
    const glob = parseTomlString({ path: CONFIG_FILE, raw: value });

    return { ...state, exempt: [...state.exempt, glob] };
  }

  if (state.section === 'pack.exempt' && PACK_EXEMPT_KEYS.has(key)) {
    return applyPackExemptLine({ key, state, value });
  }

  return state;
}

/** Parse one non-header `key = value` line starting at `index`. */
function readKeyValueLine({ index, line, lines, state }: StepKeyValueInput): { readonly nextIndex: number; readonly nextState: ConfigState } {
  const eq = line.indexOf('=');

  if (eq === NOT_FOUND) {
    return { nextIndex: index + 1, nextState: state };
  }

  const key = line.slice(0, eq).trim();
  const initial = line.slice(eq + 1).trim();
  const joined = joinTomlArray({ initial, lines, start: index + 1 });
  const nextState = applyConfigLine({ key, state, value: joined.value });

  return { nextIndex: joined.nextIndex, nextState };
}

/** Step one TOML line starting at `index`, returning updated state and the next line index. */
function readConfigLine({ index, lines, state }: StepInput): { readonly nextIndex: number; readonly nextState: ConfigState } {
  const line = stripTomlComment({ line: lines[index] ?? '' }).trim();

  if (line.length === 0) {
    return { nextIndex: index + 1, nextState: state };
  }

  const header = readSectionHeader({ line, state });

  if (Option.isSome(header)) {
    return { nextIndex: index + 1, nextState: header.value };
  }

  return readKeyValueLine({ index, line, lines, state });
}

/** Assemble the final `SyncConfig` from parsed state. */
function buildSyncConfig({ state }: BuildInput): SyncConfig {
  if (!state.hasPackSection) {
    return { exempt: state.exempt };
  }

  const exempt = buildPackExempt({ raw: state.packExempt });

  if (Option.isNone(state.uses)) {
    return { exempt: state.exempt, pack: { exempt } };
  }

  const pack: PackConfig = { exempt, uses: state.uses.value };

  return { exempt: state.exempt, pack };
}

/** Parse `tenet.toml` text into the subset of configuration that pack sync reads. */
export function parseSyncConfig({ text }: ParseSyncConfigInput): SyncConfig {
  const lines = text.split('\n');
  let state: ConfigState = { exempt: [], hasPackSection: false, packExempt: [], section: '', uses: Option.none() };
  let index = 0;

  while (index < lines.length) {
    const step = readConfigLine({ index, lines, state });

    index = step.nextIndex;
    state = step.nextState;
  }

  return buildSyncConfig({ state });
}
