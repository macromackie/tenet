export function bannerText(): string {
  const mode = import.meta.env.MODE;

  return `Running in ${mode}`;
}
