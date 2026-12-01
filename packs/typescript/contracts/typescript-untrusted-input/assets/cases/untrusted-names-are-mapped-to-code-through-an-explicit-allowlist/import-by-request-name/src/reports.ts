export async function runReport(name: string): Promise<string> {
  const report = (await import(`./reports/${name}.ts`)) as { readonly run: () => string };

  return report.run();
}
