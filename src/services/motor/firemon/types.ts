/** Normalized design-view models. These are fixture contracts, not current HTTP DTOs. */
export type Coverage = 'complete' | 'partial' | 'unknown' | 'restricted';
export type ReferenceSummary = {
  coverage: Coverage;
  securityPolicies: number | null;
  directPolicies: number;
  indirectPolicies: number;
  natPolicies: number;
  parentGroups: number;
  otherReferences: number;
  reason?: string;
};
export type FirewallObject = {
  id: number;
  snapshotId: number;
  name: string;
  kind:
    | 'address'
    | 'address-group'
    | 'service'
    | 'service-group'
    | 'route'
    | 'interface'
    | 'zone'
    | 'rule'
    | 'static-nat'
    | 'dynamic-nat';
  scope: string;
  values: string[];
  description: string;
  references: ReferenceSummary;
  members?: string[];
};
export type PolicyRule = {
  id: number;
  position: number;
  name: string;
  from: string;
  to: string;
  source: string;
  destination: string;
  service: string;
  action: 'allow' | 'deny';
  actionKnown?: boolean;
  logEvidence?: string;
  status: 'enabled' | 'disabled';
  log: boolean;
  reference?: 'direct' | 'group' | 'both';
  paths?: string[];
  pathsIncomplete?: boolean;
};
export type FirewallDevice = {
  id: number;
  instanceId: number;
  name: string;
  vendor: string;
  model: string;
  location: string;
  mode: '主备' | '单机';
  memberCount: number;
  member: string;
  context: string;
  collection: '已采集' | '部分采集' | '待采集';
  consistency: '一致' | '有差异' | '未知' | '不适用';
  snapshotId: number | null;
  capturedAt: string;
};
export type GovernanceFinding = {
  id: string;
  category: string;
  title: string;
  target: string;
  severity: '高' | '中' | '低';
  tier: 'safe' | 'review' | 'unknown';
  evidence: string;
  recommendation: string;
};
