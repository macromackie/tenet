import {
  bytes,
  type CheckReport,
  type StatusReport,
  type AskReport,
  type SyncReport,
} from "../../check/index.ts";
export type Report = CheckReport | StatusReport | AskReport | SyncReport;
export function json(report: Report) {
  return new TextDecoder().decode(bytes(report)) + "\n";
}
