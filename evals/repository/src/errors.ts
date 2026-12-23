export type ErrorCode = "invalid" | "signed-out" | "forbidden" | "not-found" | "conflict";

/** A failure the person asking can do something about. Anything else that is thrown is our fault, and answers 500. */
export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
