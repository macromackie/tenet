export {
  type EvidenceError,
  EvidenceDecodeError,
  EvidenceIntegrityError,
  EvidenceSealError,
  EvidenceInvalidError,
} from "./errors.ts";
export { decodeEvidence } from "./decode.ts";
export { ExclusionGroup, Exclusions, expand } from "./exclusions.ts";
export { isComparison } from "./coverage.ts";
export { prepareInventory } from "./seal.ts";
export {
  Timing,
  Coverage,
  type Archived,
  Defect,
  Finding,
  Row,
  CheckReport,
  ReportBytes,
} from "./report.ts";
export {
  Observation,
  Proof,
  StoredProof,
  ObligationAssessment,
  assessmentProgress,
  type Progress,
  AuthorityEvidence,
  decodeDefect,
} from "./proof.ts";
export { End, Manifest } from "./manifest.ts";
export { Playbook, PlaybookEntry, GraduationProposal } from "./playbook.ts";
export { findingFingerprint } from "./fingerprint.ts";
export { seal, type Sealed } from "./seal.ts";
export { reconcileAuthority } from "./authority.ts";
export { validateReport } from "./validate.ts";
export { verifiedProof, verifiedSeal } from "./verified.ts";
export { restore } from "./restore.ts";
export {
  AskReport,
  type ResolvedAskContext,
  buildAskReport,
  validateAskReport,
} from "./ask-report.ts";
export { parseAskTarget, resolveAskTarget, deterministicAnswer } from "./ask.ts";
export {
  semanticDigest,
  semanticObservation,
  citationSpan,
  coversDefect,
  CitationSpan,
  SemanticCitation,
  SemanticChallenge,
  SemanticSupport,
} from "./semantic.ts";
export { semanticVerifier, SemanticVerifierConfig } from "./semantic-verifier.ts";
export { RunSummary, summarize, verdict } from "./summary.ts";
