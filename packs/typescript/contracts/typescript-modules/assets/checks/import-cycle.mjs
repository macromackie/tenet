/** Find each cycle of relative imports between the scope's source files, type-only imports included. */
import process from 'node:process';
import { CONFIG_FILE, listSpecifiers, resolveRelative } from './import-specifiers.mjs';
import { listSourceFiles, locateOffset, printFindings, readSources } from './lib/index.mjs';

/**
 * The import graph: for each file, the files it imports and the offset of each import.
 * @param {{ scope: string }} input
 * @returns {Promise<Map<string, { edges: Map<string, number>, text: string }>>}
 */
async function readGraph({ scope }) {
  const files = await listSourceFiles({ scope, skip: (file) => CONFIG_FILE.test(file) });
  const known = new Set(files);
  const graph = new Map();

  for await (const source of readSources({ files, scope })) {
    const file = source.path;
    const edges = new Map();

    for (const { offset, specifier } of listSpecifiers({ source })) {
      const target = resolveRelative({ file, specifier });

      if (target !== undefined && known.has(target) && !edges.has(target)) {
        edges.set(target, offset);
      }
    }

    graph.set(file, { edges, text: source.text });
  }

  return graph;
}

/**
 * A path of imports from `from` back to `to`, or undefined when there is none.
 * @param {{ from: string, graph: Map<string, { edges: Map<string, number> }>, to: string }} input
 * @returns {readonly string[] | undefined}
 */
function findPath({ from, graph, to }) {
  const previous = new Map([[from, '']]);
  const queue = [from];

  for (const file of queue) {
    for (const target of graph.get(file)?.edges.keys() ?? []) {
      if (target === to) {
        const chain = [file];

        while (previous.get(chain[0] ?? '') !== '') {
          chain.unshift(previous.get(chain[0] ?? '') ?? '');
        }

        return [...chain, to];
      }

      if (!previous.has(target)) {
        previous.set(target, file);
        queue.push(target);
      }
    }
  }

  return;
}

/**
 * One finding per cycle: at the first import, in file order, that closes it.
 * @param {{ graph: Map<string, { edges: Map<string, number>, text: string }> }} input
 */
function findCycles({ graph }) {
  const findings = [];
  const reported = new Set();

  for (const [file, { edges, text }] of graph) {
    for (const [target, offset] of edges) {
      const back = findPath({ from: target, graph, to: file });
      const members = [...new Set(back ?? [])].toSorted().join('\n');

      if (back !== undefined && !reported.has(members)) {
        reported.add(members);

        const label = `this import closes a cycle: ${[file, ...back].join(' imports ')}`;

        findings.push({ ...locateOffset({ offset, text }), label, path: file });
      }
    }
  }

  return findings;
}

try {
  const graph = await readGraph({ scope: process.argv[2] ?? '.' });

  printFindings({ findings: findCycles({ graph }) });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
