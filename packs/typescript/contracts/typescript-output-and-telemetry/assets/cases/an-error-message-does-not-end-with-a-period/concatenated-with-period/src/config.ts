export function readSection(name: string, sections: Map<string, string>): string {
  const section = sections.get(name);

  if (section === undefined) {
    throw new TypeError('read section ' + name + ' failed' + '.');
  }

  return section;
}
