export function status(code: string): string {
  let text = 'ok';

  if (code !== 'open') {
    text = 'closed';
  } else {
    text = 'open';
  }

  return text;
}
