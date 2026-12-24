import type { Day } from "../dates.ts";
import { AppError } from "../errors.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What someone sent us as JSON. Each method takes out one field, and says what is wrong when it is not usable. */
export class Fields {
  readonly #values: Record<string, unknown>;

  private constructor(values: Record<string, unknown>) {
    this.#values = values;
  }

  static async read(request: Request): Promise<Fields> {
    const values: unknown = await request.json().catch(() => null);
    if (typeof values !== "object" || values === null) throw new AppError("invalid", "Send a JSON object.");
    return new Fields({ ...values });
  }

  text(name: string): string {
    const value = this.#values[name];
    if (typeof value !== "string" || !value.trim()) throw new AppError("invalid", `"${name}" is missing.`);
    return value.trim();
  }

  day(name: string): Day {
    const value = this.text(name);
    if (!DAY.test(value) || Number.isNaN(Date.parse(value))) {
      throw new AppError("invalid", `"${name}" should be a day, such as 2025-03-09.`);
    }
    return value;
  }

  /** A whole number that is not negative, such as a locker or an amount in cents. */
  whole(name: string): number {
    const value = this.#values[name];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      throw new AppError("invalid", `"${name}" should be a whole number.`);
    }
    return value;
  }

  oneOf<Choice extends string>(name: string, choices: readonly Choice[]): Choice {
    const value = this.text(name);
    const choice = choices.find((candidate) => candidate === value);
    if (!choice) throw new AppError("invalid", `"${name}" should be one of ${choices.join(", ")}.`);
    return choice;
  }
}
