/** Parsing numeric CLI flags such as `--budget <dollars>` and `--time-limit <seconds>`. */
import { Option } from 'effect';

const NUMBER_PATTERN = /^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+\-]?\d+)?$/v;

/** Input of `parseNumericFlag`. */
type ParseNumericFlagInput = Readonly<{
  args: readonly string[];
  help: string;
  index: number;
  label: string;
  min: number;
  prefix: string;
  token: string;
}>;

/** Result of parsing one numeric CLI flag token. */
type NumericFlagResult =
  | Readonly<{ kind: 'error'; message: string }>
  | Readonly<{ kind: 'ok'; step: number; value: number }>;

type ExtractOptionInput = Readonly<{ args: readonly string[]; index: number; prefix: string; token: string }>;
type ExtractedOption = Readonly<{ raw: Option.Option<string>; step: number }>;
type ParseNumberInput = Readonly<{ min: number; raw: string }>;

function parseNumber({ min, raw }: ParseNumberInput): Option.Option<number> {
  if (!NUMBER_PATTERN.test(raw)) {
    return Option.none();
  }

  const parsed = Number(raw);

  if (!Number.isFinite(parsed) || parsed < min) {
    return Option.none();
  }

  return Option.some(parsed);
}

function extractOptionRaw({ args, index, prefix, token }: ExtractOptionInput): ExtractedOption {
  if (token.startsWith(prefix)) {
    const sliced = token.slice(prefix.length);

    return { raw: Option.some(sliced), step: 1 };
  }

  return { raw: Option.fromNullishOr(args[index + 1]), step: 2 };
}

/** Extracts and validates a numeric CLI option value from either `--flag=value` or `--flag value`. */
export function parseNumericFlag({ args, help, index, label, min, prefix, token }: ParseNumericFlagInput): NumericFlagResult {
  const extracted = extractOptionRaw({ args, index, prefix, token });

  if (Option.isNone(extracted.raw)) {
    return { kind: 'error', message: `error: a value is required for '${label}' but none was supplied` };
  }

  const parsed = parseNumber({ min, raw: extracted.raw.value });

  if (Option.isNone(parsed)) {
    return { kind: 'error', message: `error: invalid value '${extracted.raw.value}' for '${label}': ${help}` };
  }

  return { kind: 'ok', step: extracted.step, value: parsed.value };
}
