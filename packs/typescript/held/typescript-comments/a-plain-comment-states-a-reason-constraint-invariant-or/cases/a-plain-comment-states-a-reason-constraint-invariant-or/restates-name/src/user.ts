/** Gets the user name. */
export function getUserName(user: { name: string }): string {
  return user.name;
}

/** Sets the retry count. */
export function setRetryCount(config: { retries: number }, retries: number): void {
  config.retries = retries;
}
