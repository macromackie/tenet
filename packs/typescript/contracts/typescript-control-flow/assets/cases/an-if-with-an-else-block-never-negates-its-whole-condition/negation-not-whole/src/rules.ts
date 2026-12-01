export function rules(ready: boolean, retry: boolean, a: number, b: number, c: boolean): string[] {
  const out: string[] = [];

  if (!ready) {
    return out;
  }

  if (!ready && !retry) {
    out.push('stop');
  } else {
    out.push('go');
  }

  if (a !== b || c) {
    out.push('differ');
  } else {
    out.push('same');
  }

  if (!c) {
    out.push('no');
  } else if (a > b) {
    out.push('big');
  }

  return out;
}
