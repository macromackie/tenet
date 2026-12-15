import type { Output } from "../../contracts/index.ts";
import type { Adapter } from "../diagnostics.ts";

export const formattable =
  /\.(?:[cm]?[jt]s|[jt]sx|json[5c]?|s?css|less|html?|mdx?|ya?ml|toml|vue|graphql|gql|hbs|mjml|astro|svelte|xml)$/u;

export function emptySelection(out: Output) {
  const empty = "No files found matching the given patterns.";
  const defaults =
    "No config found, using defaults. Please add a config file or try `oxfmt --init` if needed.";
  const message = out.stderr.trim();
  return (
    out.code === 0 &&
    (message === empty || message === empty + "\n" + defaults) &&
    /^Finished in [\d.]+(?:ms|s) on 0 files using \d+ threads?\.$/u.test(out.stdout.trim())
  );
}

export const oxfmt: Adapter = {
  argv(paths, config) {
    const options = config ? ["--config", config] : [];
    // With no arguments oxfmt recurses into the working directory.
    const targets = paths.length ? paths : ["--no-error-on-unmatched-pattern", "!**/*"];
    return ["oxfmt", "--list-different", ...options, ...targets];
  },
  parse(out, report) {
    report.different(out.stdout, formattable);
  },
};
