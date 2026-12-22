import { rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { analysisSources } from "./src/graph/resolution/analysis-digest.ts";
import { engineDigest } from "./src/review/agents/boundary.ts";
import { implementationInventory } from "./src/tools/implementation.ts";

const CORE_DIR = import.meta.dir;
const ENTRYPOINT = join(CORE_DIR, "src", "main.ts");
const OUTFILE = join(CORE_DIR, "bin", "tenet");

const compileOptions = {
  aot: true,
  trim: { locales: ["en"] },
  functionSource: false,
  disallowCodeGenerationFromStrings: "strict",
  autoloadDotenv: false,
  autoloadBunfig: false,
  aotAllowCodeFromDisk: false,
} satisfies Bun.CompileBuildOptions;

export const buildSettings = {
  compile: true,
  ...compileOptions,
  bytecode: false,
  sourcemap: "external",
  minify: true,
  webContainerFallback: false,
} as const;

function requireGlibc() {
  const report = process.report?.getReport?.();
  const header = report && "header" in report ? report.header : undefined;
  if (
    !header ||
    typeof header !== "object" ||
    !("glibcVersionRuntime" in header) ||
    !header.glibcVersionRuntime
  ) {
    throw new Error("Standalone Linux builds require glibc. musl is unsupported.");
  }
}

const oxcTarget = `@oxc-parser/binding-${process.platform}-${process.arch}${process.platform === "linux" ? "-gnu" : ""}`;
const oxcBindingExports = [
  "parse",
  "parseSync",
  "parseRaw",
  "parseRawSync",
  "rawTransferSupported",
  "ExportExportNameKind",
  "ExportImportNameKind",
  "ExportLocalNameKind",
  "ImportNameKind",
  "ParseResult",
  "Severity",
];
const oxcBindingsModule = `import binding from ${JSON.stringify(oxcTarget)};\nexport const { ${oxcBindingExports.join(", ")} } = binding;\nexport default binding;\n`;

const oxcBindingsPlugin: Bun.BunPlugin = {
  name: "oxc-parser-standalone-bindings",
  setup(build) {
    build.onLoad({ filter: /oxc-parser\/src-js\/bindings\.js$/ }, () => ({
      contents: oxcBindingsModule,
      loader: "js",
    }));
    build.onLoad({ filter: /oxc-parser\/src-js\/(index|visit\/index)\.js$/ }, async (args) => {
      const source = await Bun.file(args.path).text();
      const binding = "const require = createRequire(import.meta.url)";
      if (!source.includes(binding)) {
        throw new Error(`Unrecognized oxc-parser binding loader at ${args.path}`);
      }
      let contents = source
        .replace(/import\s*\{\s*createRequire\s*\}\s*from\s*["'](?:node:)?module["'];?/g, "")
        .replace(binding, "");
      if (args.path.endsWith("/src-js/index.js")) {
        const eager = '({ parseSyncRaw, parse: parseRaw } = require("./raw-transfer/eager.js"));';
        const lazy =
          '({ parseSyncLazy, parse: parseLazy, Visitor: LazyVisitor } = require("./raw-transfer/lazy.js"));';
        if (!contents.includes(eager) || !contents.includes(lazy)) {
          throw new Error("Unrecognized oxc-parser raw-transfer loader");
        }
        contents = contents
          .replace(eager, 'throw new Error("Raw transfer is disabled in standalone builds");')
          .replace(lazy, 'throw new Error("Lazy transfer is disabled in standalone builds");');
      }
      return { contents, loader: "js" };
    });
    build.onLoad({ filter: /@earendil-works\/pi-codemode\/dist\/wasm\.js$/ }, async (args) => {
      const source = await Bun.file(args.path).text();
      const fallback = 'createRequire(import.meta.url).resolve("quickjs-wasi/quickjs.wasm")';
      if (!source.includes(fallback)) {
        throw new Error(`Unrecognized pi-codemode wasm loader at ${args.path}`);
      }
      const contents = source
        .replace('import { createRequire } from "node:module";', "")
        .replace(fallback, '(() => { throw new Error("Explicit quickjs wasmPath required"); })()');
      return { contents, loader: "js" };
    });
  },
};

const standaloneMacrosPlugin: Bun.BunPlugin = {
  name: "standalone-macros",
  setup(build) {
    const macros = [
      ["graph/resolution/summaries.ts", "analysisSources", "analysis-digest", analysisSources()],
      ["review/agents/instructions.ts", "engineDigest", "boundary", engineDigest()],
      ["tools/catalog.ts", "implementationInventory", "implementation", implementationInventory()],
    ] as const;
    const pending = new Set<string>();
    for (const [file, name, module, value] of macros) {
      const path = join(CORE_DIR, "src", file);
      pending.add(file);
      const declaration = `import { ${name} } from "./${module}.ts" with { type: "macro" };`;
      build.onLoad({ filter: new RegExp(file.replace(".", "\\.") + "$") }, async (args) => {
        if (args.path !== path) return;
        const source = await Bun.file(path).text();
        const lines = source.split("\n");
        const index = lines.indexOf(declaration);
        if (index < 0 || lines.lastIndexOf(declaration) !== index) {
          throw new Error(`Expected exactly one ${name} macro import in ${file}`);
        }
        lines[index] = `function ${name}() { return ${JSON.stringify(value)}; }`;
        pending.delete(file);
        return { contents: lines.join("\n"), loader: "ts" };
      });
    }
    build.onEnd((result) => {
      if (result.success && pending.size) {
        throw new Error(`Missing macro consumers: ${[...pending].join(", ")}`);
      }
    });
  },
};

const CORE_SRC_PREFIX = resolve(CORE_DIR, "src") + sep;
const ALLOWED_FIRST_PARTY_WARNINGS = new Map<string, RegExp>([
  [resolve(CORE_DIR, "src", "check", "evidence", "search.ts"), /\bTS100058\b/],
]);

function isUnexpectedFirstPartyWarning(file: string | undefined, message: string) {
  if (!file) return false;
  const absolute = resolve(CORE_DIR, file);
  if (!absolute.startsWith(CORE_SRC_PREFIX)) return false;
  const allowed = ALLOWED_FIRST_PARTY_WARNINGS.get(absolute);
  return !allowed?.test(message);
}

function isDisallowedDiagnostic(file: string | undefined, message: string) {
  return /\b(?:TS100014|TS100053)\b/.test(message) || isUnexpectedFirstPartyWarning(file, message);
}

function reportDiagnostic(log: Bun.BuildOutput["logs"][number]) {
  const position = log.position;
  const file = position?.file.split("node_modules/").at(-1);
  const location = position ? `${file}:${position.line}:${position.column} ` : "";
  console.error(location + log.message);
  return isDisallowedDiagnostic(position?.file, log.message);
}

function verifyCompilation({ success, logs }: Bun.BuildOutput) {
  const statistics = [];
  for (const log of logs) {
    if (log.level === "verbose") statistics.push(log.message);
    else if (reportDiagnostic(log)) success = false;
  }
  if (!success) throw new Error("Standalone compilation failed");
  const report = statistics.join("\n");
  for (const name of ["ImageFunctionsEmitted", "CodeBytesEmitted"]) {
    const count = Number(new RegExp(`^${name} +(\\d+)$`, "m").exec(report)?.[1]);
    if (!(count > 0)) throw new Error(`Missing or nonpositive AOT statistic ${name}`);
    console.log(name, count);
  }
}

if (import.meta.main) {
  if (process.platform === "linux") requireGlibc();
  for (const role of ["coordinate", "review", "ask", "rubric"]) {
    const skill = Bun.file(join(CORE_DIR, "src", "review", "skills", role + ".md"));
    if (!skill.size || skill.size > 2048) throw new Error("Invalid embedded review skill " + role);
  }
  try {
    const result = await Bun.build({
      entrypoints: [
        ENTRYPOINT,
        "./src/review/codemode-worker.ts",
        "./src/sandbox/fingerprint-worker.ts",
      ],
      compile: { outfile: OUTFILE, ...compileOptions, explain: "statistics" },
      sourcemap: buildSettings.sourcemap,
      minify: buildSettings.minify,
      plugins: [oxcBindingsPlugin, standaloneMacrosPlugin],
      throw: false,
    });
    verifyCompilation(result);
  } finally {
    for (const suffix of [".map", ".map.js"]) {
      rmSync(OUTFILE + suffix, { force: true });
    }
  }
}
