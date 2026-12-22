import { Schema } from "effect";
import { Digest, fingerprint } from "../../snapshot/index.ts";
import { Text, compare, distinctIds } from "../policy/policy-values.ts";
import {
  fileSubject,
  Subject,
  subjectId,
  type SubjectSet,
  type PathSet,
  type pathDigest,
} from "./plan-schema.ts";

const References = Schema.Array(
  Schema.Struct({
    id: Digest,
    ranges: Schema.Array(Schema.Tuple([Schema.Natural, Schema.Natural])),
  }),
).check(Schema.makeFilter(distinctIds));
const Entry = Schema.Union([Schema.Tuple([Schema.Natural, Text]), Subject]);
const CanonicalPath = Text.check(
  Schema.makeFilter(
    (path) => !/^[A-Za-z]:|\\|(?:^|\/)(?:\.{1,2}|\.git|\.tenet)?(?:\/|$)/u.test(path),
  ),
);
export const Tables = Schema.Struct({
  files: Schema.Array(CanonicalPath).check(
    Schema.makeFilter((files) => files.every((f, i) => f > (files[i - 1] ?? ""))),
  ),
  subjects: Schema.Array(Entry),
  pathSets: References,
  subjectSets: References,
});
type Tables = typeof Tables.Type;

// Different policy cells can assign different roles to the same path.
function key(member: Subject) {
  const detail = fileSubject(member) ? "file:" + member.role : fingerprint(member);
  return member.id + "\0" + detail;
}

// Sorted sets usually cover long runs of adjacent entries. Each pair is [start, end).
function ranges(values: readonly string[], index: Map<string, number>) {
  const result: [number, number][] = [];
  for (const value of values) {
    const ref = index.get(value) ?? -1;
    const last = result.at(-1);
    if (last && last[1] === ref) last[1]++;
    else result.push([ref, ref + 1]);
  }
  return result;
}

export function tables(sets: readonly SubjectSet[], paths: readonly PathSet[]): Tables {
  const names = new Set<string>();
  const entries = new Map<string, Subject>();
  for (const set of paths) for (const path of set.paths) names.add(path);
  const keys = new Map<Subject, string>();
  function register(member: Subject) {
    const name = key(member);
    if (fileSubject(member)) names.add(member.id);
    entries.set(name, member);
    return name;
  }
  const groups = sets.map(({ id, members }) => ({
    id,
    keys: members.map((m) => keys.getOrInsertComputed(m, register)),
  }));
  const files = [...names].sort();
  const indices = new Map(files.map((file, i) => [file, i]));
  const subjects = [...entries].sort(([a], [b]) => compare(a, b));
  const positions = new Map(subjects.map(([name], i) => [name, i]));
  return {
    files,
    subjects: subjects.map(([, m]) => (fileSubject(m) ? [indices.get(m.id) ?? -1, m.role] : m)),
    pathSets: paths.map(({ id, paths }) => ({ id, ranges: ranges(paths, indices) })),
    subjectSets: groups.map(({ id, keys }) => ({ id, ranges: ranges(keys, positions) })),
  };
}

function expand<T>(table: readonly T[], ranges: Tables["pathSets"][number]["ranges"]) {
  const values: T[] = [];
  let previous = -1;
  for (const [start, end] of ranges) {
    if (start <= previous || start >= end || end > table.length) return;
    for (let i = start; i < end; i++) {
      const value = table[i];
      if (value === undefined) return;
      values.push(value);
    }
    previous = end;
  }
  return Object.freeze(values);
}
function unpackSubjects({ files, subjects }: Tables) {
  const entries: Subject[] = [];
  let previous = "";
  for (const entry of subjects) {
    let member: Subject;
    if ("id" in entry) {
      if (fileSubject(entry)) return;
      member = entry;
    } else {
      const [index, role] = entry;
      const path = files[index];
      if (!path) return;
      member = Object.freeze({
        id: path,
        path,
        role,
        target: path,
        symbol: null,
        gap: null,
        ratchet: null,
      });
    }
    const current = key(member);
    if (current <= previous) return;
    previous = current;
    entries.push(member);
  }
  return entries;
}

function complete({ files, subjects, pathSets, subjectSets }: Tables) {
  const usedFiles = new Uint8Array(files.length);
  const usedSubjects = new Uint8Array(subjects.length);
  for (const { ranges } of pathSets)
    for (const [start, end] of ranges) usedFiles.fill(1, start, end);
  for (const { ranges } of subjectSets)
    for (const [start, end] of ranges) usedSubjects.fill(1, start, end);
  for (const entry of subjects) if (!("id" in entry)) usedFiles[entry[0]] = 1;
  return !usedFiles.includes(0) && !usedSubjects.includes(0);
}

export function unpack(input: Tables, digest: typeof pathDigest) {
  const { files, pathSets, subjectSets } = input;
  const entries = unpackSubjects(input);
  if (!entries) return;
  const paths: PathSet[] = [];
  const sets: SubjectSet[] = [];
  for (const { id, ranges } of pathSets) {
    const values = expand(files, ranges);
    if (!values || digest(values) !== id) return;
    paths.push({ id, paths: values });
  }
  for (const { id, ranges } of subjectSets) {
    const members = expand(entries, ranges);
    if (!members || !members.every((m, i) => m.id > (members[i - 1]?.id ?? ""))) return;
    if (subjectId(members, digest) !== id) return;
    sets.push({ id, members });
  }
  if (complete(input)) return { paths, sets };
  return;
}
