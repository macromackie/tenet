// Compiles Tenet ahead of time into one executable that needs neither Bun nor node_modules.
import { join } from "node:path";

export async function build(): Promise<string> {
  const outfile = join(import.meta.dir, "../../bin/tenet");
  await Bun.build({
    entrypoints: [join(import.meta.dir, "src/cli.ts")],
    minify: true,
    compile: {
      outfile,
      aot: true,
      trim: { locales: ["en"] },
      functionSource: false,
      disallowCodeGenerationFromStrings: "strict",
    },
  });
  return outfile;
}

if (import.meta.main) console.log(await build());
