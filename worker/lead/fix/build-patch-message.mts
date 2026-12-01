import type { FixTarget } from './types.mts';

/** Input of `buildPatchMessage`. `kept` is the diff of fixes kept earlier in the run, and `feedback` why earlier attempts were rejected. */
type BuildPatchMessageInput = { readonly feedback: readonly string[]; readonly kept: string; readonly target: FixTarget };

/** The lines that show the fixes kept so far, when there are any. */
function describeKept(kept: string): readonly string[] {
  if (kept.length === 0) {
    return [];
  }

  return ['Fixes kept earlier in this run, already applied before your edits:', '```diff', kept, '```'];
}

/** The lines that say why earlier patches for this bug were rejected, when there were any. */
function describeFeedback(feedback: readonly string[]): readonly string[] {
  if (feedback.length === 0) {
    return [];
  }

  const numbered = [...feedback.entries()].map(([index, reason]) => `- attempt ${String(index + 1)}: ${reason}`);

  return ['Earlier patches for this bug were rejected:', ...numbered];
}

/** Builds the message of one patch job: the bug, the fixes kept so far, and why earlier patches were rejected. */
export function buildPatchMessage({ feedback, kept, target }: BuildPatchMessageInput): string {
  const findings = target.findings.map((finding) => `- ${finding.path}:${String(finding.line)} ${finding.label}`);
  const governed = target.contract.governed.join(', ');

  return [
    `Contract: ${target.contract.name}. It governs: ${governed}`,
    `Violated clause: ${target.clause.sentence}`,
    'Findings:',
    ...findings,
    ...describeKept(kept),
    ...describeFeedback(feedback),
  ].join('\n');
}
