import type {
  TrafficDesignSelection,
  TrafficDraftRow,
  TrafficProposal,
} from './traffic-batch-types';
export type TrafficOrderInput = {
  batchId: string;
  rowId: string;
  selection: TrafficDesignSelection;
};
export type TrafficOrderEvidence = {
  batchId: string;
  rowId: string;
  input: TrafficDraftRow;
  proposals: TrafficProposal[];
  evidenceSetId: string;
  analysisFingerprint: string;
  configurationOnly: true;
};
