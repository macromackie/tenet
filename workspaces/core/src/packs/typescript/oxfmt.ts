import type { Adapter } from "../diagnostics.ts";

export const formattable =
  /\.(?:[cm]?[jt]s|[jt]sx|json[5c]?|s?css|less|html?|mdx?|ya?ml|toml|vue|graphql|gql|hbs|mjml|astro|svelte|xml)$/u;

export const oxfmt: Adapter = {
  argv(paths, config) {
    const options = config ? ["--config", config] : [];
    return ["oxfmt", "--list-different", ...options, ...paths];
  },
  parse(out, report) {
    report.different(out.stdout, formattable);
  },
};
