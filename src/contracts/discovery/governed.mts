/** Resolving which project files a contract governs given its scope, `governs`, `[[exempt]]`, and `[[pack.exempt]]`. */
import { Option } from 'effect';
import {
  type CompiledExemptions,
  type CompiledGoverns,
  isGovernedBy,
  isPackExempt,
  isPathExempt,
} from '../settings/index.mts';

/** Input of `listProjectGovernedFiles`. */
type ListProjectGovernedFilesInput = Readonly<{
  exemptions: CompiledExemptions;
  files: readonly string[];
  governs: CompiledGoverns;
  packContract: Option.Option<string>;
  scope: string;
}>;

type StripScopeInput = Readonly<{ file: string; scope: string }>;

type CheckExemptInput = Readonly<{
  exemptions: CompiledExemptions;
  file: string;
  packContract: Option.Option<string>;
}>;

function stripScope({ file, scope }: StripScopeInput): Option.Option<string> {
  if (scope.length === 0) {
    return Option.some(file);
  }

  const prefix = `${scope}/`;

  if (file.startsWith(prefix)) {
    const relative = file.slice(prefix.length);

    return Option.some(relative);
  }

  return Option.none();
}

function isFileExempt({ exemptions, file, packContract }: CheckExemptInput): boolean {
  if (Option.isSome(packContract)) {
    return isPackExempt({ contract: packContract, exemptions, path: file });
  }

  return isPathExempt({ exemptions, path: file });
}

/**
 * Returns the subset of `files` (root-relative) governed by a contract at `scope` with `governs`, leaving out
 * `[[exempt]]` files and, when `packContract` is `Option.some(name)`, `[[pack.exempt]]` files for it.
 */
export function listProjectGovernedFiles({
  exemptions,
  files,
  governs,
  packContract,
  scope,
}: ListProjectGovernedFilesInput): readonly string[] {
  const governed: string[] = [];

  for (const file of files) {
    if (isFileExempt({ exemptions, file, packContract })) {
      continue;
    }

    const relative = stripScope({ file, scope });

    if (Option.isSome(relative) && isGovernedBy({ governs, path: relative.value })) {
      governed.push(file);
    }
  }

  return governed;
}
