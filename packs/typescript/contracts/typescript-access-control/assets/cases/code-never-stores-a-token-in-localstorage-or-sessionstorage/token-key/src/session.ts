export function saveSession(token: string): void {
  localStorage.setItem('authToken', token);
}
