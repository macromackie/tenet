export function newToken(): string {
  let token = '';

  for (let index = 0; index < 32; index += 1) {
    token += Math.floor(Math.random() * 16).toString(16);
  }

  return token;
}
