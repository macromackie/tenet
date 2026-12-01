/**
 * The compare harness: a dependency-free Node script that runs in the sandbox. It reads `config.json` beside it, loads
 * the original and every clean version, calls the entry on each generated input, and prints one line per input with
 * each module's output or thrown error, then a last line that says which versions loaded.
 */

/** The source of `harness.mjs`. */
export const HARNESS_SOURCE = String.raw`import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
const prefix = config.prefix;

function encode(value) {
  if (value === undefined) return { $undefined: true };
  if (typeof value === 'number' && !Number.isFinite(value)) return { $number: String(value) };
  if (typeof value === 'bigint') return { $bigint: String(value) };
  if (typeof value === 'function' || typeof value === 'symbol') return { ['$' + typeof value]: true };
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(encode);
  if (value instanceof Map) return { $map: [...value].map(encode) };
  if (value instanceof Set) return { $set: [...value].map(encode) };
  if (value instanceof Date) return { $date: Number.isNaN(value.getTime()) ? 'invalid' : value.toISOString() };
  const out = {};
  for (const key of Object.keys(value).sort()) out[key] = encode(value[key]);
  return out;
}

async function load(specifier) {
  try {
    return { module: await import(new URL(specifier, import.meta.url).href), ok: true };
  } catch (error) {
    return { error: String(error), ok: false };
  }
}

async function call(loaded, args) {
  if (!loaded.ok) return null;
  try {
    const value = await loaded.module[config.entry](...structuredClone(args));
    return JSON.stringify(encode(value));
  } catch (error) {
    return JSON.stringify({ $threw: error instanceof Error ? error.name : typeof error });
  }
}

async function readInputs() {
  const seen = new Map();
  for (const specifier of config.generators) {
    const loaded = await load(specifier);
    if (!loaded.ok || typeof loaded.module.default !== 'function') continue;
    let list;
    try {
      list = await loaded.module.default(config.seed);
    } catch {
      continue;
    }
    if (!Array.isArray(list)) continue;
    for (const item of list.slice(0, config.maxInputs)) {
      const args = Array.isArray(item) ? item : [item];
      seen.set(JSON.stringify(args), args);
    }
  }
  return [...seen.values()];
}

const original = await load(config.original);
const versions = [];
for (const specifier of config.versions) versions.push(await load(specifier));
const inputs = await readInputs();
if (original.ok) {
  for (const args of inputs) {
    const outputs = [await call(original, args)];
    for (const version of versions) outputs.push(await call(version, args));
    console.log(prefix + JSON.stringify({ input: JSON.stringify(args), outputs }));
  }
}
console.log(prefix + JSON.stringify({ done: true, inputs: inputs.length, loaded: versions.map((version) => version.ok), original: original.ok ? null : original.error }));
`;
