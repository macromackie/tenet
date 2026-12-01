export function greeting(ready: boolean, name: string): string {
  if (ready) {
    return `Hello ${name}`;
  } else {
    return 'Please wait';
  }
}
