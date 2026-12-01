export function refreshLater(code: string): void {
  setTimeout(`${code}()`, 100);
}
