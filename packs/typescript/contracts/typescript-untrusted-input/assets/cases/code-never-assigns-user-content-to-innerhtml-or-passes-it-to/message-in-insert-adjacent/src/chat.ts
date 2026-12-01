export function appendMessage(list: HTMLElement, message: { readonly from: string; readonly text: string }): void {
  list.insertAdjacentHTML('beforeend', `<li><b>${message.from}</b> ${message.text}</li>`);
}
