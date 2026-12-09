/**
 * Persistent worker pool for pack check tests: keeps the runtime and pack `lib/` warm across
 * check runs, falling back to bounded `execFile` for non-`.mjs` check commands.
 */
import { execFile, spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { createInterface } from 'node:readline';

/** The most a check may print in a test. */
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/** The fallback checks running now, and the ones that wait for a free core. */
let running = 0;
const waiting = [];

/** Persistent worker script: keeps the runtime and `lib/` warm across check runs. */
const WORKER_SCRIPT = `
import { realpathSync, writeSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { format } from 'node:util';

const realOut = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);
const realLog = console.log;
const realInfo = console.info;
const realWarn = console.warn;
const realError = console.error;
let seq = 0;

function writeReply(payload) {
  const buf = Buffer.from(payload, 'utf-8');
  let offset = 0;

  while (offset < buf.length) {
    offset += writeSync(3, buf, offset, buf.length - offset);
  }
}

function clearModuleCache(script) {
  if (typeof require === 'undefined' || !require.cache) return;
  delete require.cache[script];
  try {
    delete require.cache[realpathSync(script)];
  } catch {}
}

process.exit = (code = 0) => { throw { __tenetExit: Number(code) }; };

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of rl) {
  if (!line) continue;
  const { script, scope } = JSON.parse(line);
  let stdout = '';
  let stderr = '';
  let status = 0;
  process.stdout.write = (chunk) => { stdout += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf-8'); return true; };
  process.stderr.write = (chunk) => { stderr += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf-8'); return true; };
  console.log = (...args) => { stdout += format(...args) + '\\n'; };
  console.info = (...args) => { stdout += format(...args) + '\\n'; };
  console.warn = (...args) => { stderr += format(...args) + '\\n'; };
  console.error = (...args) => { stderr += format(...args) + '\\n'; };
  process.argv = [process.execPath, script, scope];
  process.exitCode = 0;
  try {
    process.chdir(scope);
    clearModuleCache(script);
    await import(pathToFileURL(script).href + '?r=' + String(++seq));
    status = Number(process.exitCode ?? 0);
  } catch (err) {
    if (err && typeof err === 'object' && '__tenetExit' in err) {
      status = err.__tenetExit;
    } else {
      stderr += (err instanceof Error ? err.stack ?? err.message : String(err)) + '\\n';
      status = 2;
    }
  } finally {
    clearModuleCache(script);
    process.stdout.write = realOut;
    process.stderr.write = realErr;
    console.log = realLog;
    console.info = realInfo;
    console.warn = realWarn;
    console.error = realError;
  }
  writeReply(JSON.stringify({ status, stdout, stderr }) + '\\n');
}
`;

const MAX_WORKERS = Math.max(1, Math.min(availableParallelism(), 8));
const allWorkers = [];
const idleWorkers = [];
const pendingJobs = [];

function spawnWorker() {
  const child = spawn(process.execPath, ['-e', WORKER_SCRIPT], { stdio: ['pipe', 'pipe', 'inherit', 'pipe'] });
  const lines = createInterface({ input: child.stdio[3] });
  const worker = { child, resolve: null };

  child.stdout?.resume();

  lines.on('line', (line) => {
    const done = worker.resolve;

    worker.resolve = null;
    done?.(JSON.parse(line));
    dispatchNext(worker);
  });

  child.on('exit', () => {
    if (worker.resolve !== null) {
      const done = worker.resolve;

      worker.resolve = null;
      done({ status: 2, stdout: '', stderr: 'worker exited unexpectedly\n' });
    }
  });

  allWorkers.push(worker);

  return worker;
}

function dispatchNext(worker) {
  const next = pendingJobs.shift();

  if (next === undefined) {
    idleWorkers.push(worker);

    return;
  }

  worker.resolve = next.resolve;
  worker.child.stdin.write(`${JSON.stringify({ scope: next.scope, script: next.script })}\n`);
}

function runInWorker({ scope, script }) {
  return new Promise((resolve) => {
    const idle = idleWorkers.pop();

    if (idle !== undefined) {
      idle.resolve = resolve;
      idle.child.stdin.write(`${JSON.stringify({ scope, script })}\n`);

      return;
    }

    if (allWorkers.length < MAX_WORKERS) {
      const worker = spawnWorker();

      worker.resolve = resolve;
      worker.child.stdin.write(`${JSON.stringify({ scope, script })}\n`);

      return;
    }

    pendingJobs.push({ resolve, scope, script });
  });
}

/** Close every running persistent worker cleanly. Safe to call more than once. */
export function closeWorkers() {
  for (const worker of allWorkers) {
    worker.child.stdin.end();
  }

  allWorkers.length = 0;
  idleWorkers.length = 0;
}

/**
 * Run one check command on one tree, with `{assets}` and `{scope}` expanded. As many checks run at once as the
 * machine has cores, and the others wait their turn.
 * @param {{ assets: string, command: string, scope: string }} input
 * @returns {Promise<{ status: number | string | null, stdout: string, stderr: string }>}
 */
export function runCommand({ assets, command, scope }) {
  const argv = command.split(' ').map((part) => part.replaceAll('{assets}', assets).replaceAll('{scope}', scope));

  if (argv[0] === 'node' && argv.length === 3 && argv[1].endsWith('.mjs')) {
    return runInWorker({ scope: argv[2], script: argv[1] });
  }

  const file = argv[0] === 'node' ? process.execPath : argv[0];

  return new Promise((resolve) => {
    const start = () => {
      running += 1;
      execFile(file, argv.slice(1), { cwd: scope, encoding: 'utf-8', maxBuffer: MAX_OUTPUT_BYTES }, (error, stdout, stderr) => {
        running -= 1;
        waiting.shift()?.();
        resolve({ status: error === null ? 0 : error.code, stdout, stderr });
      });
    };

    if (running < availableParallelism()) {
      start();
    } else {
      waiting.push(start);
    }
  });
}
