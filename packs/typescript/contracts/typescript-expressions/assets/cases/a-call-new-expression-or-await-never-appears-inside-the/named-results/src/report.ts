export function report(order: { id: string }): void {
  const text = JSON.stringify(order);

  console.log(text);
}
