/** Reading the cases file of one clause. */
import { readFile } from 'node:fs/promises';
import { type Option, Result, Schema } from 'effect';
import { settle } from '../../cases/index.mts';
import { CasesFile } from '../../protocol/index.mts';

/** Input of `readCasesFile`. */
type ReadCasesFileInput = { readonly path: string };

const decodeCases = Schema.decodeUnknownResult(CasesFile, { onExcessProperty: 'error' });

/** Input of `parseJson`. */
type ParseJsonInput = { readonly json: string };

/** A parsed JSON value, not yet trusted. */
type Parsed = { readonly value: unknown };

/** Parses JSON text into a value that is not yet trusted. */
function parseJson({ json }: ParseJsonInput): Parsed {
  const value: unknown = JSON.parse(json);

  return { value };
}

/** The failure of text that is not JSON. */
function refuseJson(): string {
  return 'not json';
}

/** Reads `assets/cases/<clause id>.json`. None when it is missing or does not hold a valid cases file. */
export async function readCasesFile({ path }: ReadCasesFileInput): Promise<Option.Option<CasesFile>> {
  async function readText(): Promise<string> {
    return await readFile(path, 'utf-8');
  }

  const text = await settle({ run: readText });

  const parsed = Result.flatMap(text, (json) => {
    function parseText(): Parsed {
      return parseJson({ json });
    }

    return Result.try({ catch: refuseJson, try: parseText });
  });

  const decoded = Result.flatMap(parsed, ({ value }) => decodeCases(value));

  return Result.getSuccess(decoded);
}
