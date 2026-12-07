export type Row = {
  key: string;
  source: string;
  destination: string;
  service: string;
  notes: string;
};
export type Normalized = Row & {
  status: string;
  sources: string[];
  destinations: string[];
  services: string[];
  error?: { field: string; reason: string };
};
export type SavedRequest = {
  id: number;
  version: number;
  title: string;
  rows?: Row[];
  rowCount: number;
  domainId: number;
  createdAt: string;
  updatedAt: string;
};
export type Basis = {
  snapshots: Record<string, number>;
  versions: Record<string, number>;
  contexts?: Record<string, number>;
  unavailable?: Record<string, string>;
};
type Issue = { code: string; message?: string; stage: string; rowKey?: string };
export type Outcome = {
  instanceId: number;
  instanceName: string;
  snapshotId: number;
  fromZone: string;
  toZone: string;
  scope: string;
  verdict: string;
  path: string;
  view: string;
  inScope: boolean;
  conditional: boolean;
  traffic: string[];
  allowed: string[];
  denied: string[];
  unknown: string[];
  unmatched: string[];
  rules: {
    id: string;
    name: string;
    action: string;
    disabled: boolean;
    scheduleState: string;
  }[];
  nat?: {
    original: string[];
    translated: string[];
    exact: boolean;
    possibleAllocation: boolean;
  };
};
export type ResultRow = Normalized & {
  verdict: string;
  issues: Issue[];
  outcomes: Outcome[];
};
export type Analysis = {
  id: number;
  requestId: number;
  requestVersion: number;
  domainId: number;
  status: string;
  stale: boolean;
  errorCode: string;
  basis?: Basis;
  result?: { rows: ResultRow[] };
  createdAt: string;
  finishedAt: string | null;
};
type Proof = {
  baseDigest: string;
  resultDigest: string;
  targetSatisfied: boolean;
  outsidePreserved: boolean;
  natUnchanged: boolean;
};
export type DraftDevice = {
  instanceId: number;
  instanceName: string;
  snapshotId: number;
  revision: string;
  inputs: {
    rowKey: string;
    disposition: string;
    fromZone: string;
    toZone: string;
    traffic: string[];
  }[];
  changes: {
    kind: string;
    rule: string;
    sources: string[];
    destinations: string[];
    services: string[];
  }[];
  plan?: {
    verified: boolean;
    proof: Proof;
    commands: string[];
    rollback: string[];
  };
};
export type Draft = {
  rowKeys: string[];
  id: number;
  analysisId: number;
  version: number;
  status: string;
  stale: boolean;
  title: string;
  notes: string;
  updatedAt: string;
  errorCode: string;
  basis?: Basis;
  result?: { verified: boolean; issues: Issue[]; devices: DraftDevice[] };
};
