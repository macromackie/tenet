import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { Snapshot } from "../../snapshot/index.ts";
import { type Adapter, type Diagnostics, type Invocation, Position, Text } from "../diagnostics.ts";
import { contents } from "../inspection.ts";

const Report = Schema.fromJsonString(
  Schema.Struct({
    diagnostics: Schema.Array(Schema.Unknown),
    number_of_files: Schema.optionalKey(Schema.Unknown),
  }),
);
const Diagnostic = Schema.Struct({
  filename: Text,
  code: Text,
  message: Text,
  severity: Schema.Literals(["warning", "error"]),
  labels: Schema.NonEmptyArray(
    Schema.Struct({ span: Schema.Struct({ line: Position, column: Position }) }),
  ),
});

function document(output: string, report: Diagnostics) {
  const start = output.indexOf("{");
  if (start < 0) return report.malformed();
  const prefix = output.slice(0, start).trim();
  if (prefix)
    report.gap = prefix.startsWith("No files found") ? prefix : "Unexpected Oxlint prefix";
  let depth = 0;
  const json = output.slice(start);
  for (const token of json.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/gu)) {
    if (token[0] === "{") depth++;
    if (token[0] === "}") depth--;
    if (depth !== 0) continue;
    const end = token.index + 1;
    if (json.slice(end).trim()) report.gap ??= "Unexpected output after Oxlint report";
    return report.read(Report, json.slice(0, end));
  }
  return report.malformed();
}

export const oxlint: Adapter = {
  argv(paths, config) {
    const options = config ? ["--config", config] : [];
    return ["oxlint", "--format", "json", "--deny-warnings", ...options, ...paths];
  },
  parse(out, report) {
    const data = document(out.stdout, report);
    if (!data) return;
    for (const value of data.diagnostics) {
      const row = report.read(Diagnostic, value);
      if (!row) continue;
      const { line, column } = row.labels[0].span;
      report.add({
        path: row.filename,
        line,
        column,
        code: row.code,
        message: row.message,
        severity: row.severity,
      });
    }
    report.checked = report.read(Schema.Natural, data.number_of_files) ?? undefined;
  },
};

const Config = Schema.Struct({ ignorePatterns: Schema.Array(Schema.String) });

function matcher(pattern: string) {
  const negated = pattern.startsWith("!");
  const body = pattern.replace(/^!/u, "").replace(/^\.\//u, "").replace(/\/$/u, "");
  const anchored = body.includes("/");
  const glob = new Bun.Glob(body.replace(/^\//u, ""));
  return {
    pattern,
    negated,
    matches(path: string) {
      for (let part = path; part !== "."; part = posix.dirname(part)) {
        if (part === path && pattern.endsWith("/")) continue;
        if (glob.match(anchored ? part : posix.basename(part))) return true;
      }
      return false;
    },
  };
}

export const oxlintExclusions = Effect.fnUntraced(
  function* (snapshot: Snapshot, root: string, name: string, sources: readonly string[]) {
    const config = posix.join(root, name);
    const text = yield* contents(snapshot, snapshot.file(config));
    if (!text) return [];
    const raw = yield* Effect.try((): unknown => Bun.JSONC.parse(text));
    const { ignorePatterns } = yield* Schema.decodeUnknownEffect(Config)(raw);
    return yield* Effect.try(() => {
      const rules = ignorePatterns.map(matcher);
      const exclusions = [];
      // A count cannot establish which files were re-included by an ordered negation.
      const verified = rules.every((rule) => !rule.negated);
      for (const path of sources) {
        const local = posix.relative(root, path);
        const match = rules.findLast((rule) => rule.matches(local));
        if (match && !match.negated)
          exclusions.push({ path, pattern: match.pattern, config, verified });
      }
      return exclusions;
    });
  },
  Effect.catch(() => Effect.succeed([])),
);

export function reconcileOxlint(inv: Invocation, report: Diagnostics) {
  const excluded = inv.exclusions ?? [];
  const checked = report.checked;
  const missing = inv.count - (checked ?? 0);
  const paths = new Set(excluded.map((e) => e.path));
  const confirmed =
    checked !== undefined &&
    checked > 0 &&
    missing >= excluded.length &&
    paths.size === excluded.length &&
    excluded.every((e) => "verified" in e && e.verified === true) &&
    !report.failures.some((f) => paths.has(posix.join(inv.cwd, f.path)) || paths.has(f.path));
  return {
    excluded: confirmed ? excluded : [],
    unexplained: confirmed ? missing - excluded.length : missing,
  };
}

export function checkOxlintCoverage(inv: Invocation, report: Diagnostics) {
  if (report.checked === undefined || report.checked === inv.count) return;
  const { excluded, unexplained } = reconcileOxlint(inv, report);
  if (!unexplained) return;
  const reason = excluded.length
    ? `Oxlint skipped ${excluded.length} explicitly excluded files in ${inv.cwd} and left ${unexplained} unexplained.`
    : coverageGap(inv, report.checked);
  report.gap = report.gap ? reason + " " + report.gap : reason;
}

function coverageGap(inv: Invocation, checked: number) {
  const missing = inv.count - checked;
  if (missing < 0) return `Oxlint reported ${checked} files for ${inv.count} inputs in ${inv.cwd}.`;
  const counts = `Oxlint checked ${checked} of ${inv.count} files in ${inv.cwd} (${missing} skipped).`;
  const matches = inv.exclusions ?? [];
  const first = matches[0];
  if (!first) return counts + " Oxlint did not identify the skipped paths.";
  const paths = matches.map(({ path, pattern }) => `${path} (${pattern})`);
  const detail = `${first.config} ignorePatterns match ${paths.join(", ")}.`;
  if (matches.length === missing) return counts + " " + detail;
  return counts + " " + detail + " The matches do not explain the reported count.";
}
