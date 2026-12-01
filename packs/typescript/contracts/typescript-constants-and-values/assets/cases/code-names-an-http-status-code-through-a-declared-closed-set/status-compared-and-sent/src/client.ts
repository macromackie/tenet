export function isMissing(response: Response): boolean {
  return 404 === response.status;
}
