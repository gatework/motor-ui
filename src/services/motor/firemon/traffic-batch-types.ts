/** Device-local configuration coverage. None of these types implies reachability. */
export type TrafficProtocol = 'tcp' | 'udp' | 'ip';
export type TrafficDraftRow = {
  id: string;
  source: string;
  destination: string;
  /** Default for unqualified ports; explicit TCP/UDP tokens keep their protocol. */
  protocol: TrafficProtocol;
  ports: string;
  remark?: string;
};
export type TrafficScope = {
  instanceId: number | null;
  snapshotId: number | null;
  context?: string;
};
export type TrafficField =
  | 'source'
  | 'destination'
  | 'ports'
  | 'protocol'
  | 'remark'
  | 'row';
export type TrafficIssue = {
  field: TrafficField;
  code: string;
  message: string;
  token?: string;
};
export type TrafficAddressRange = {
  text: string;
  start: number;
  end: number;
  prefix: number;
};
export type TrafficServiceRange = {
  text: string;
  protocol: TrafficProtocol;
  portStart: number;
  portEnd: number;
};
export type TrafficNormalizedRow = {
  sources: string[];
  destinations: string[];
  services: string[];
  sourceRanges: TrafficAddressRange[];
  destinationRanges: TrafficAddressRange[];
  serviceRanges: TrafficServiceRange[];
  /** Address entries × destination entries × services, not individual packets. */
  combinationCount: number;
};
export type TrafficValidation = {
  valid: boolean;
  errors: TrafficIssue[];
  warnings: string[];
  normalized?: TrafficNormalizedRow;
};
export type TrafficAnalysisStatus = 'existing' | 'add' | 'modify' | 'review';
export type TrafficCoverageSlice = {
  source: string;
  destination: string;
  service: string;
  ruleIds: number[];
  reason: string;
};
export type TrafficCombinationEvidence = {
  id: string;
  source: string;
  destination: string;
  service: string;
  status: 'covered' | 'partial' | 'uncovered' | 'review';
  covered: TrafficCoverageSlice[];
  uncovered: TrafficCoverageSlice[];
  review: TrafficCoverageSlice[];
};
export type TrafficPolicyMatch = {
  evidenceSetId: string;
  ruleId: number;
  ruleName: string;
  position: number;
  action: 'allow' | 'deny';
  status: 'enabled' | 'disabled';
  kind: 'covered' | 'deny' | 'disabled' | 'uncertain';
  sources: string[];
  destinations: string[];
  services: string[];
  notes: string[];
};
export type TrafficFieldDiff = {
  field: 'source' | 'destination' | 'service';
  before: string[];
  after: string[];
  retained: string[];
  added: string[];
  removed: string[];
};
export type TrafficProposal = {
  evidenceSetId: string;
  id: string;
  rowId: string;
  kind: 'add' | 'modify';
  ruleId?: number;
  ruleName: string;
  sources: string[];
  destinations: string[];
  services: string[];
  /** Exact new traffic boxes; never combine unrelated source/destination pairs. */
  uncoveredCombinations: TrafficCoverageSlice[];
  conditions: {
    evidenceSource: string;
    sourceZone: string;
    destinationZone: string;
    application: string;
    nat: string;
    routing: string;
  };
  diff: TrafficFieldDiff[];
  reason: string;
  /** Only modifications need a separate explicit acceptance, in addition to selecting a row. */
  requiresAcceptance: boolean;
  motor?: {
    analysisId: number;
    draftId: number;
    version: number;
    instanceId: number;
    snapshotId: number;
    commands: string[];
    baseline: string;
    expected: string;
  };

  insertBeforeRuleId?: number;
  insertBeforeRuleName?: string;
  configurationOnly: true;
};
export type TrafficRowAnalysis = {
  rowId: string;
  input: TrafficDraftRow;
  status: TrafficAnalysisStatus;
  validation: TrafficValidation;
  normalized?: TrafficNormalizedRow;
  matches: TrafficPolicyMatch[];
  proposals: TrafficProposal[];
  combinations: TrafficCombinationEvidence[];
  coverage: {
    total: number;
    covered: number;
    partial: number;
    uncovered: number;
    review: number;
  };
  reasons: string[];
  reachability: 'not-evaluated';
  fingerprint: string;
};
export type TrafficBatchAnalysis = {
  evidenceSetId: string;
  scope: TrafficScope;
  supported: boolean;
  analysisKind: 'device-configuration-coverage';
  rows: TrafficRowAnalysis[];
  limitations: string[];
  summary: {
    total: number;
    valid: number;
    invalid: number;
    existing: number;
    add: number;
    modify: number;
    review: number;
    combinations: number;
    proposalCount: number;
  };
  /** Stable fixture digest for stale-draft detection; not an authorization signature. */
  fingerprint: string;
};
export type TrafficDesignSelection = {
  version: 1;
  scope: TrafficScope;
  sourceDraft: TrafficDraftRow[];
  selectedRowIds: string[];
  selectedCandidates: TrafficProposal[];
  acceptedModificationIds: string[];
  analysisFingerprint: string;
};

export const TRAFFIC_LIMITS = {
  rows: 100,
  fieldItems: 32,
  fieldCharacters: 8192,
  remarkCharacters: 2000,
  combinationsPerRow: 512,
  combinationsPerBatch: 5000,
  evidenceSlicesPerRow: 8192,
  fileBytes: 5 * 1024 * 1024,
  workbookExpandedBytes: 20 * 1024 * 1024,
  workbookEntries: 128,
  workbookColumns: 64,
  workbookRows: 10000,
  cellCharacters: 32767,
} as const;
