const identifier = /[$_\p{ID_Continue}]+/gu;
const syntax = new Set(
  (
    "as assert async await break case catch class const continue def default do else enum export " +
    "extends false finally fn for from function if implements import in interface let match new " +
    "null None of pass private pub public raise return self static struct super switch this throw " +
    "true try type typeof undefined use var void while with yield"
  ).split(" "),
);
function eligible(token: string) {
  return /^[$_\p{ID_Start}]/u.test(token) && /\p{L}/u.test(token) && !syntax.has(token);
}

// Keep the original spelling and byte boundaries separate from prose normalization.
export function splitQuotes(text: string) {
  const quotes: string[] = [];
  const prose = text.replace(
    /`([^`]*)`|"([^"]*)"|“([^”]*)”|(?<![\p{L}\p{N}])['‘]([^'’]+)['’](?![\p{L}\p{N}])/gu,
    (match) => {
      quotes.push(match.slice(1, -1));
      return " ";
    },
  );
  if (/[`"“”]/u.test(prose) || quotes.some((q) => !q.trim())) return;
  return { prose, quotes };
}

function complete(before: string, value: string, after: string) {
  const startsInside = /[$_\p{ID_Continue}]$/u.test(before) && /^[$_\p{ID_Continue}]/u.test(value);
  const endsInside = /[$_\p{ID_Continue}]$/u.test(value) && /^[$_\p{ID_Continue}]/u.test(after);
  return !startsInside && !endsInside;
}

function proposition(before: string, value: string, after: string) {
  if (!/(?:^|\n|[.!?]\s+)(?:[-*]\s+)?$/u.test(before)) return false;
  if (!/[.!?]$/u.test(value) && !/^(?:\s*\n|\s*$)/u.test(after)) return false;
  return (value.match(identifier) ?? []).length >= 2;
}

function balanced(value: string) {
  const stack: string[] = [];
  const pairs = new Map([
    ["(", ")"],
    ["[", "]"],
    ["{", "}"],
  ]);
  const code = value.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/gu, "");
  for (const char of code) {
    const end = pairs.get(char);
    if (end) stack.push(end);
    else if (")]}".includes(char) && stack.pop() !== char) return false;
  }
  return !stack.length;
}

function expression(value: string) {
  const tokens = value.match(identifier) ?? [];
  if (!tokens.some(eligible) && !/^(?:return|throw|raise)\s+\S/u.test(value)) return false;
  return !/[.,=:+*/-]$/u.test(value) && balanced(value);
}

function matches(source: string, quote: string, policy: boolean) {
  const value = quote.trim();
  if (!policy && !expression(value)) return false;
  for (let i = source.indexOf(value); i >= 0; i = source.indexOf(value, i + 1)) {
    const before = source.slice(0, i);
    const after = source.slice(i + value.length);
    if (policy ? proposition(before, value, after) : complete(before, value, after)) return true;
  }
  return false;
}

type Field = NonNullable<ReturnType<typeof splitQuotes>>;

export function groundedProse(field: Field, sources: string[], policy = false) {
  if (field.quotes.length || policy) {
    if (field.quotes.some((q) => sources.some((source) => matches(source, q, policy))))
      return field.prose;
    return undefined;
  }
  const names = new Set(sources.flatMap((s) => s.match(identifier) ?? []).filter(eligible));
  const name = field.prose.match(identifier)?.find((word) => names.has(word));
  if (!name) return;
  return field.prose.replace(identifier, (word) => (word === name ? " " : word));
}
