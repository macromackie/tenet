import { join } from "node:path";

const CORE_DIR = import.meta.dir;
const ENTRYPOINT = join(CORE_DIR, "src", "main.ts");
const OUTFILE = join(CORE_DIR, "bin", "tenet");

const oxcBindingsPlugin: Bun.BunPlugin = {
  name: "oxc-parser-standalone-bindings",
  setup(build) {
    build.onLoad({ filter: /oxc-parser\/src-js\/(bindings|visit\/index)\.js$/ }, async (args) => {
      const source = await Bun.file(args.path).text();
      const binding = "const require = createRequire(import.meta.url)";
      if (!source.includes(binding)) {
        throw new Error(`Unrecognized oxc-parser binding loader at ${args.path}`);
      }
      let contents = source.replace(binding, "");
      if (args.path.endsWith("/bindings.js")) {
        // Remove the downloader before Bun resolves its absolute package path.
        const fallback = "require('./webcontainer-fallback.cjs')";
        if (!contents.includes(fallback)) {
          throw new Error("Unrecognized oxc-parser WebContainer fallback");
        }
        contents = contents.replace(fallback, "undefined");
      }
      return { contents, loader: "js" };
    });
  },
};

for (const role of ["coordinate", "review", "challenge", "ask", "rubric"]) {
  const skill = Bun.file(join(CORE_DIR, "src", "review", "skills", role + ".md"));
  if (!skill.size || skill.size > 2048) throw new Error("Invalid embedded review skill " + role);
}
const result = await Bun.build({
  entrypoints: [ENTRYPOINT, "./src/review/codemode-worker.ts"],
  compile: {
    outfile: OUTFILE,
    autoloadDotenv: false,
    autoloadBunfig: false,
  },
  format: "esm",
  bytecode: true,
  minify: true,
  plugins: [oxcBindingsPlugin],
});

if (!result.success) {
  for (const log of result.logs) {
    console.error(log);
  }
  process.exit(1);
}
