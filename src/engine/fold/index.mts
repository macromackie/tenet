/** Streaming event fold: applying worker events to disk as they arrive and merging them into a report. */
export { applyFoldEvent } from './apply-event.mts';
export { buildQuestionKey } from './build-question-key.mts';
export { createFold } from './create-fold.mts';
export { reportInto } from './report-into.mts';
export type { FoldHandle, FoldSnapshot, PieceEvent } from './types.mts';
