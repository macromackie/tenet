export const MAX_RETRIES = 3;

export class HttpClient {
  readonly #userId: string;

  constructor(userId: string) {
    this.#userId = userId;
  }
}

export function readInvoice(id: string): string {
  return id;
}
