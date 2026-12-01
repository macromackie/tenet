const SESSION_KEY = 'session';

export function saveSession(session: { readonly accessToken: string }): void {
  sessionStorage.setItem(SESSION_KEY, session.accessToken);
}
