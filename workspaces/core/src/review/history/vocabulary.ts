import type { HistoryCitation } from "../../check/index.ts";

const path =
  /(?<![\p{L}\d_@.~/\\-])((?:[\p{L}\d_@.~-]*[/\\])+[\p{L}\d_@.~-]+|[\p{L}\d_@.-]*\.[a-zA-Z][\w-]*)(?:(?::L?|#L)(\d+)(?::(\d+))?(?:[-–]L?(\d+)(?::(\d+))?)?)?/gu;
type Location = NonNullable<HistoryCitation["location"]>;
function contains(loc: Location, line?: string, column?: string, end?: string, last?: string) {
  if (!line) return true;
  const from = Number(line),
    to = Number(end ?? line);
  if (from < loc.line || to > loc.endLine || from > to) return false;
  return columns(loc, from, to, Number(column), Number(last));
}
function orDefault(value: number, fallback: number) {
  return Number.isNaN(value) ? fallback : value;
}
function columns(loc: Location, from: number, to: number, column: number, last: number) {
  const min = from === loc.line ? loc.column : 1;
  const max = to === loc.endLine ? loc.endColumn : Infinity;
  const start = orDefault(column, min);
  const stop = orDefault(last, max);
  return (
    start >= min &&
    (from !== loc.endLine || start < loc.endColumn) &&
    stop >= 1 &&
    stop <= max &&
    (from !== to || start <= stop)
  );
}

function* mentions(text: string) {
  for (const [match, raw, line, col, end, last] of text.matchAll(path)) {
    const name = raw?.replace(/\.$/u, "");
    if (!name) continue;
    yield { name, match, line, col, end, last };
  }
}

export function vocabulary(text: string) {
  return new Set(Array.from(mentions(text), (m) => m.name));
}

export function locations(
  text: string,
  source: { findings: readonly Pick<HistoryCitation, "location">[]; names: ReadonlySet<string> },
  links: HistoryCitation[],
  ids: Set<string>,
  prose: boolean,
) {
  const known = [...source.findings, ...links].flatMap((v) => v.location ?? []);
  for (const { name, match, line, col, end, last } of mentions(text)) {
    if (/^R\d+\/F\d+$/u.test(name) && !line) continue;
    if (known.some((l) => l.path === name && contains(l, line, col, end, last))) {
      ids.add(match);
      continue;
    }
    if (!prose || line) return false;
    if (!source.names.has(name) && !["and/or", "e.g", "i.e"].includes(name)) return false;
  }
  return true;
}
