export const word = /[a-z\/]+/giv;
export const built = new RegExp('^a$', 'giv');

export function ratio(total: number, count: number, scale: number): string {
  // /^a$/ is only shown here
  return `${total / count / scale} /x/`;
}
