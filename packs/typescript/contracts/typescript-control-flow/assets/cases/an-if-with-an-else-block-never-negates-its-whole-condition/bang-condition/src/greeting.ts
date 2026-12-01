export function greeting(ready: boolean, name: string): string {
  if (!ready) {
    return 'Please wait';
  } else {
    return `Hello ${name}`;
  }
}
