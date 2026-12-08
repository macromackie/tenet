/** Lists all 15 golden screens paired with their `Report` values and `SourceLines` providers. */
import { NO_SOURCES, type Report, type SourceLines } from 'tenet/report';
import { buildContractSources, buildRefundSources, buildTimeoutSources } from './builders/index.mts';
import {
  buildAsk,
  buildCheckHolds,
  buildCheckNoModel,
  buildCheckUnverified,
  buildCheckViolated,
  buildDocumentFailure,
  buildEmptyHome,
  buildFix,
  buildHome,
  buildImprove,
  buildPullRequest,
  buildRequire,
  buildReviewQuestion,
  buildScan,
  buildWorkerFailure,
} from './screens/index.mts';

/** One golden screen: its canonical name, `Report` value, and `SourceLines` fixture. */
export type GoldenScreen = {
  readonly name: string;
  readonly report: Report;
  readonly sources: SourceLines;
};

/** Returns all 15 canonical golden screens in contract order. */
export function listScreens(): readonly GoldenScreen[] {
  return [
    { name: 'home', report: buildHome(), sources: NO_SOURCES },
    { name: 'home-empty', report: buildEmptyHome(), sources: NO_SOURCES },
    { name: 'scan', report: buildScan(), sources: buildRefundSources() },
    { name: 'check-holds', report: buildCheckHolds(), sources: NO_SOURCES },
    { name: 'check-violated', report: buildCheckViolated(), sources: buildTimeoutSources() },
    { name: 'check-unverified', report: buildCheckUnverified(), sources: NO_SOURCES },
    { name: 'check-no-model', report: buildCheckNoModel(), sources: NO_SOURCES },
    { name: 'fix', report: buildFix(), sources: NO_SOURCES },
    { name: 'review-question', report: buildReviewQuestion(), sources: NO_SOURCES },
    { name: 'require', report: buildRequire(), sources: NO_SOURCES },
    { name: 'ask', report: buildAsk(), sources: NO_SOURCES },
    { name: 'improve', report: buildImprove(), sources: buildRefundSources() },
    { name: 'pull-request', report: buildPullRequest(), sources: buildRefundSources() },
    { name: 'failure-document', report: buildDocumentFailure(), sources: buildContractSources() },
    { name: 'failure-worker', report: buildWorkerFailure(), sources: NO_SOURCES },
  ];
}
