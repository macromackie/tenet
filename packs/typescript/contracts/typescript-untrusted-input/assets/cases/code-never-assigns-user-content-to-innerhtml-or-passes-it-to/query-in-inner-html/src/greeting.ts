export function showGreeting(element: HTMLElement): void {
  const name = new URLSearchParams(window.location.search).get('name');

  element.innerHTML = `<b>Welcome, ${name}</b>`;
}
