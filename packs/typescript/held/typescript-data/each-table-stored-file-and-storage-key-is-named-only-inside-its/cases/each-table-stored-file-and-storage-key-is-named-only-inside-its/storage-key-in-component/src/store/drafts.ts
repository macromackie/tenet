export function saveDraft(text: string): void {
  localStorage.setItem('invoice-draft', text);
}
