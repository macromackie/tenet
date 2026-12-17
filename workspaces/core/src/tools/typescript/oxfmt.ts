import { posix } from "node:path";
import type { Adapter, Invocation } from "../diagnostics.ts";

export const formattable =
  /\.(?:[cm]?[jt]s|[jt]sx|json[5c]?|s?css|less|html?|mdx?|ya?ml|toml|vue|graphql|gql|hbs|mjml|astro|svelte|xml)$/u;

function quote(value: string) {
  return /^[\w./-]+$/u.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
}

export function formatterGuidance(inv: Invocation, path: string) {
  const options = inv.argv.slice(0, inv.argv.length - inv.count);
  const target = "./" + posix.relative(inv.cwd, path);
  const command = [...options, target].map(quote).join(" ");
  return `From tool root ${quote(inv.cwd)}, recheck this file with \`${command}\`.`;
}

export const oxfmt: Adapter = {
  argv(paths, config) {
    const options = config ? ["--config", config] : [];
    // With no arguments oxfmt recurses into the working directory.
    const targets = paths.length ? paths : ["--no-error-on-unmatched-pattern", "!**/*"];
    return ["oxfmt", "--list-different", ...options, ...targets];
  },
  parse({ out, report }) {
    report.different(out.stdout, formattable);
  },
};
