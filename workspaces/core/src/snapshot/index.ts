import type { DerivedSummaryStoreShape } from "./summaries.ts";

export type DerivedSummaryReader = Pick<DerivedSummaryStoreShape, "read">;
export {
  SnapshotNotFoundError,
  SnapshotInvalidError,
  SnapshotMissingBlobError,
  type SnapshotError,
} from "./errors.ts";
export {
  Entry,
  Member,
  Change,
  Path,
  type Snapshot,
  type SideBytes,
  type Revision,
} from "./model.ts";
export { Manifest } from "./manifest.ts";
export { GitOid } from "./git.ts";
export { capture, captureSeed, changedSince } from "./capture.ts";
export { captureGenerated } from "./capture.ts";
export { GeneratedPath, FilePath, Directory } from "./paths.ts";
export { alias, canonicalPath, aliasChanges, directoryAliases } from "./resolve-alias.ts";
export { project } from "./inputs.ts";
export { hashBytes, jsonBytes, fingerprint, Digest, isDigest, Json } from "./digest.ts";
export { diff, type RenameHint } from "./diff.ts";
export { hunks, DiffPage } from "./hunks.ts";
export {
  captureHistory,
  type ChangeWindow,
  type HistoryCommit,
  type HistoryChange,
} from "./history.ts";
export {
  DerivedSummaryIdentity,
  DerivedSummaryStore,
  type DerivedSummaryStoreShape,
} from "./summaries.ts";
export { gitExecutable } from "./git-process.ts";
