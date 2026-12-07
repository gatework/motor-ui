export type Options = {
  kinds: string[];
  vendors: string[];
  captureProfiles: string[];
  maxConfigBytes: number;
  maxCollectionTargets: number;
  vendorCapabilities: {
    vendor: string;
    parse: boolean;
    haObservation: boolean;
    design: boolean;
    migration: boolean;
  }[];
};
export type Domain = {
  ignoredOwnershipRoutes?: string[];
  id: number;
  name: string;
  description: string;
  isDefault: boolean;
  version: number;
  instanceCount: number;
};
export type Instance = {
  id: number;
  deviceId: number | null;
  deviceName: string;
  deviceIp: string;
  domainId: number;
  name: string;
  vendor: string;
  context: string;
  policyContextId: number;
  clusterId: number | null;
  clusterName: string;
  role: string;
  version: number;
  archivedAt: string | null;
  currentSnapshotId: number | null;
  latestSnapshot: { id: number; complete: boolean; createdAt: string } | null;
  snapshotAt: string | null;
  lastObservedAt: string | null;
  lastOrigin: string;
  basisObservedAt: string | null;
  basisUsable: boolean;
  basisReason: string;
  scopeNeedsReview: boolean;
  protectedZones: string[];
  protectedNetworks: string[];
};
export type Connection = {
  profile: string;
  profileSource: string;
  inferredProfile: string;
  protocol: string;
  port: number;
  version: number;
  readReady: boolean;
  writeReady: boolean;
  reason: string;
  writeReason: string;
};
export type Appliance = {
  id: number;
  deviceId: number;
  name: string;
  vendor: string;
  state: string;
  clusterId: number | null;
  version: number;
  ip: string;
  model: string;
  software: string;
  deviceStatus: string;
  clusterName: string;
  role: string;
  observedRole: string;
  observedAt: string | null;
  roleMismatch: boolean;
  suggestion?: {
    name: string;
    applianceIds: number[];
    activeApplianceId: number;
  };
  instances: Instance[];
  connection: Connection;
};
export type Member = {
  applianceId: number;
  deviceId: number;
  name: string;
  ip: string;
  role: string;
  observedRole: string;
  observedAt: string | null;
  instanceIds: number[];
};
export type Cluster = {
  id: number;
  name: string;
  domainName: string;
  domainId: number;
  mode: string;
  members: Member[];
  activeApplianceId: number;
  confirmedAt: string | null;
  confirmedBy: number | null;
  consistent: boolean | null;
  issues: string[];
  version: number;
  vendor: string;
  confirmations: {
    id: number;
    applianceId: number;
    actorId: number;
    confirmedAt: string;
    clusterVersion: number;
  }[];
};
export type Snapshot = {
  id: number;
  instanceId: number;
  current: boolean;
  origin: string;
  revision: string;
  software: string;
  parserVersion: string;
  complete: boolean;
  semanticDigest: string;
  sourceDigest: string;
  sourceBytes: number;
  capturedAt: string | null;
  createdAt: string;
  diagnosticCount: number;
  diagnostics?: {
    reason?: string;
    message?: string;
    code?: string;
    line?: number;
  }[];
  objectCounts?: Record<string, number>;
};
export type Zone = {
  configuredNetworks?: string[];
  excludedNetworks?: string[];
  id: string;
  name: string;
  networks: string[];
  boundNetworks: string[];
  protected: boolean;
};
export type Coverage = {
  instanceId: number;
  snapshotId: number | null;
  version: number;
  complete: boolean;
  origin: string;
  protectedZones: string[];
  protectedNetworks: string[];
  networks: string[];
  zones: Zone[];
};
export type Job = {
  id: number;
  status: string;
  createdAt: string;
  finishedAt: string | null;
  errorCode?: string;
};
export type ImportJob = Job & {
  instanceId: number;
  filename: string;
  complete: boolean;
  sourceBytes: number;
  snapshotId: number | null;
  capturedAt: string | null;
};
export type Target = {
  id: number;
  instanceId: number;
  deviceId: number;
  status: string;
  errorCode: string;
  snapshotId: number | null;
  startedAt: string | null;
  finishedAt: string | null;
};
export type Batch = Job & {
  kind: string;
  targetCount: number;
  succeededCount: number;
  failedCount: number;
  cancelledCount: number;
  cancelRequested: boolean;
  createdBy: number;
  targets?: Target[];
};
export type NativeObject = {
  evidence?: {
    lines?: string[];
    sources?: string[];
    destinations?: string[];
    services?: string;
    resolution?: string;
  };
  id: number;
  snapshotId: number;
  kind: string;
  nativeId: string;
  name: string;
  scope: string;
  position: number;
  disabled: boolean;
  summary: string;
  detail?: Record<string, unknown>;
};
export type References = {
  uses: { role: string; object: NativeObject }[];
  usedBy: { role: string; object: NativeObject }[];
};
export type Finding = {
  id: string;
  category: string;
  rules: string[];
  by: string[];
  reasons: string[];
  tier: string;
  evidence: string;
  detail?: string;
};
export type Lifecycle = Job & {
  kind: string;
  snapshotId: number;
  result?: {
    baseline: string;
    verified: boolean;
    blocked: boolean;
    verifyError?: string;
    targetVendor?: string;
    disabledDenies?: string[];
    review?: {
      findings: Finding[];
      incomplete: string[];
      duplicate_rule_ids: string[];
    };
    items?: {
      kind: string;
      source: string;
      target: string[];
      fidelity: string;
      reason?: string;
    }[];
    script?: { commands: string[]; rollback: string[] };
  };
};
