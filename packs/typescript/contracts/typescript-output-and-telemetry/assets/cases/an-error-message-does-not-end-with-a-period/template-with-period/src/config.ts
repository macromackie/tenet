export class ConfigError extends Error {}

export function readSection(name: string, sections: Map<string, string>): string {
  const section = sections.get(name);

  if (section === undefined) {
    throw new ConfigError(`read section ${JSON.stringify(name)}: missing.`, { cause: name });
  }

  return section;
}
