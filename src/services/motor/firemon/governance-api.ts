import { request } from '../http';
import { records } from './live/catalogue';
import type { LedgerRule } from './policy-ledger';
import type {
  ExceptionState,
  PortDefinition,
  RiskControl,
  RiskException,
  RiskFinding,
  RiskSpace,
} from './risk-governance';
import type { FirewallObject } from './types';

type PortRecord = Omit<PortDefinition, 'protocol'> & {
  protocol: 'tcp' | 'udp';
};
type ControlRecord = Omit<
  RiskControl,
  'action' | 'sourceNetworks' | 'destinationNetworks'
> & {
  action: 'permit' | 'deny' | 'any';
  source: string;
  destination: string;
};
type Settings = {
  version: number;
  ports: PortRecord[];
  controls: ControlRecord[];
};
type FindingRecord = {
  objectId?: number;
  ruleId: string;
  name: string;
  position: number;
  from?: string[];
  to?: string[];
  action: 'permit' | 'deny';
  controlId: string;
  controlVersion: number;
  fingerprint: string;
  raw?: RiskSpace;
  remaining?: RiskSpace[];
  status: RiskFinding['status'];
  reasons?: string[];
  exceptionIds?: number[];
};
type ExceptionRecord = Pick<
  RiskException,
  | 'title'
  | 'owner'
  | 'reason'
  | 'startsAt'
  | 'endsAt'
  | 'createdAt'
  | 'controlId'
  | 'controlVersion'
> & {
  id: number;
  ruleId: string;
  fingerprint: string;
  scope: RiskSpace;
  state: ExceptionState;
  revokedAt?: string;
};
export type ConvergenceFinding = {
  id: string;
  category: string;
  tier: 'safe' | 'review';
  rules?: string[];
  objects?: { kind: string; name: string }[];
  evidence: string;
  reasons?: string[];
  detail?: string;
};
export type LifecycleJob = {
  id: number;
  kind: 'convergence' | 'cleanup' | 'risk' | 'migration';
  status:
    | 'queued'
    | 'running'
    | 'succeeded'
    | 'failed'
    | 'cancelled'
    | 'cancelling';
  errorCode?: string;
  reviewId?: number;
  findingIds?: string[];
  result?: {
    review?: { findings?: ConvergenceFinding[]; incomplete?: string[] };
    verified?: boolean;
    blocked?: boolean;
    verifyError?: string;
    script?: { commands?: string[]; rollback?: string[] };
  };
};
export type GovernanceRecord = {
  snapshotId: number;
  at: string;
  canReview: boolean;
  writable: boolean;
  zones: string[];
  settings: Settings;
  review?: LifecycleJob;
  findings: FindingRecord[];
  exceptions: ExceptionRecord[];
  truncated: boolean;
};

const root = '/netops/firemon';
const scope = (snapshot: number) => `${root}/snapshots/${snapshot}`;
const split = (values: string) =>
  values
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
export const servicesIn = (spaces: RiskSpace[]) => [
  ...new Set(
    spaces.flatMap((space) =>
      split(space.service).map((service) => service.toUpperCase()),
    ),
  ),
];
export function scopeAddresses(
  space: RiskSpace | undefined,
  side: 'src' | 'dst',
) {
  return space ? split(space[side]) : [];
}
export const jobPending = (job?: LifecycleJob) =>
  job?.status === 'queued' ||
  job?.status === 'running' ||
  job?.status === 'cancelling';
export function readGovernance(
  id: number,
  at: string | null,
  signal?: AbortSignal,
) {
  return request<GovernanceRecord>(`${scope(id)}/governance`, {
    query: at ? { at } : {},
    signal,
  });
}
export function runRiskReview(
  id: number,
  settingsVersion: number,
  requestKey = crypto.randomUUID(),
) {
  return request<LifecycleJob>(`${scope(id)}/risk-reviews`, {
    method: 'POST',
    body: { requestKey, settingsVersion },
  });
}
export function saveRiskSettings(
  id: number,
  version: number,
  ports: PortDefinition[],
  controls: RiskControl[],
) {
  return request<Settings>(`${scope(id)}/risk-settings`, {
    method: 'PUT',
    body: {
      version,
      ports: ports.map((port) => ({
        ...port,
        protocol: port.protocol.toLowerCase(),
      })),
      controls: controls.map(
        ({ sourceNetworks, destinationNetworks, action, ...row }) => ({
          ...row,
          source: sourceNetworks.join(','),
          destination: destinationNetworks.join(','),
          action: action === 'allow' ? 'permit' : action,
        }),
      ),
    },
  });
}
export function approveException(
  id: number,
  reviewId: number,
  finding: RiskFinding,
  input: RiskException,
  requestKey: string,
) {
  if (!finding.evidence?.nativeRuleId) throw new Error('当前风险缺少策略证据');
  return request<ExceptionRecord>(`${scope(id)}/risk-exceptions`, {
    method: 'POST',
    body: {
      requestKey,
      reviewId,
      controlId: finding.control.id,
      ruleId: finding.evidence.nativeRuleId,
      fingerprint: finding.policy.fingerprint,
      title: input.title,
      owner: input.owner,
      reason: input.reason,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      scope: {
        src: input.sourceNetworks.join(','),
        dst: input.destinationNetworks.join(','),
        service: input.services.join(',').toLowerCase(),
      },
    },
  });
}
export function revokeException(id: string) {
  return request<null>(
    `${root}/risk-exceptions/${encodeURIComponent(id)}/revoke`,
    { method: 'POST' },
  );
}
export function runLifecycle(
  snapshotId: number,
  kind: 'convergence' | 'cleanup',
  options?: { reviewId: number; findingIds: string[] },
  requestKey = crypto.randomUUID(),
) {
  return request<LifecycleJob>(`${scope(snapshotId)}/lifecycle`, {
    method: 'POST',
    body: { requestKey, kind, ...options },
  });
}
export function readJob(id: number, signal?: AbortSignal) {
  return request<LifecycleJob>(`${root}/lifecycle/${id}`, { signal });
}
export async function latestJob(
  snapshotId: number,
  kind: 'convergence' | 'cleanup',
  signal?: AbortSignal,
) {
  const page = await request<{ list: LifecycleJob[] }>(
    `${scope(snapshotId)}/lifecycle`,
    { query: { kind, pageSize: 1 }, signal },
  );
  return page.list[0] ? readJob(page.list[0].id, signal) : undefined;
}

function settingsModel(settings?: Settings) {
  const ports: PortDefinition[] = (settings?.ports ?? []).map((port) => ({
    ...port,
    protocol: port.protocol === 'tcp' ? 'TCP' : 'UDP',
  }));
  const controls: RiskControl[] = (settings?.controls ?? []).map(
    ({ action, source, destination, ...control }) => ({
      ...control,
      portIds: control.portIds ?? [],
      action: action === 'permit' ? 'allow' : action,
      sourceNetworks: split(source),
      destinationNetworks: split(destination),
    }),
  );
  return { ports, controls, settingsVersion: settings?.version };
}

export function governanceModels(
  data: GovernanceRecord | undefined,
  ledger: LedgerRule[],
  savedSettings?: Settings,
) {
  const reviewedSettings = settingsModel(data?.settings);
  const byControl = new Map(reviewedSettings.controls.map((c) => [c.id, c]));
  const ledgerById = new Map(ledger.map((rule) => [rule.id, rule]));
  const findings: RiskFinding[] = (data?.findings ?? []).flatMap((f) => {
    const control = byControl.get(f.controlId);
    if (!control || control.version !== f.controlVersion) return [];
    const raw = f.raw ? [f.raw] : [];
    const rules = ledgerById.get(f.objectId ?? 0);
    const policy: RiskFinding['policy'] = {
      id: f.objectId ?? 0,
      name: f.name,
      position: f.position,
      from: f.from?.join(' / ') || '任意区域',
      to: f.to?.join(' / ') || '任意区域',
      action: f.action === 'permit' ? 'allow' : 'deny',
      enabled: true,
      owner: rules?.owner && rules.owner !== '—' ? rules.owner : '',
      fingerprint: f.fingerprint,
      source: scopeAddresses(f.raw, 'src'),
      destination: scopeAddresses(f.raw, 'dst'),
      services: servicesIn(raw),
      unresolved: f.reasons ?? [],
    };
    return [
      {
        id: `${f.controlId}:${f.objectId || f.fingerprint}`,
        policy,
        control,
        rawSlices: [],
        effectiveSlices: [],
        evidence: { nativeRuleId: f.ruleId, raw, remaining: f.remaining ?? [] },
        exceptionIds: (f.exceptionIds ?? []).map(String),
        status: f.status,
        coverage: f.reasons?.length ? 'partial' : 'complete',
        reasons: f.reasons ?? [],
        matchedPorts: policy.services,
      },
    ];
  });
  const known = new Map(
    findings.map((f) => [f.policy.fingerprint, f.policy.id]),
  );
  const exceptions: RiskException[] = (data?.exceptions ?? []).map((e) => ({
    id: String(e.id),
    title: e.title,
    owner: e.owner,
    reason: e.reason,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    createdAt: e.createdAt,
    controlId: e.controlId,
    controlVersion: e.controlVersion,
    policyId: known.get(e.fingerprint) ?? 0,
    policyFingerprint: e.fingerprint,
    nativeRuleId: e.ruleId,
    state: e.revokedAt ? 'revoked' : 'approved',
    currentState: e.state,
    scopeMode: 'frozen',
    sourceNetworks: scopeAddresses(e.scope, 'src'),
    destinationNetworks: scopeAddresses(e.scope, 'dst'),
    services: servicesIn([e.scope]),
  }));
  // Findings and exceptions belong to the review. Editors can use a newer
  // acknowledged revision while its review is still being refreshed.
  const editable =
    savedSettings &&
    savedSettings.version > (reviewedSettings.settingsVersion ?? 0)
      ? settingsModel(savedSettings)
      : reviewedSettings;
  return { ...editable, findings, exceptions };
}

const categories: Record<string, string> = {
  'unused-object': '移除未引用对象',
  'empty-object': '空对象',
  disabled: '移除停用规则',
  expired: '已到期规则',
  'never-matches': '无法命中的规则',
  incomplete: '不完整规则',
  redundant: '冗余规则',
  shadowed: '被前序规则覆盖',
  mergeable: '可合并规则',
  broad: '收紧策略范围',
  'zero-hit': '零命中规则',
  'no-log': '日志策略',
  'duplicate-object': '重复对象',
};
export function cleanupCandidates(
  job: LifecycleJob | undefined,
  objects: FirewallObject[],
  ledger: LedgerRule[],
) {
  return (job?.result?.review?.findings ?? []).map((f) => {
    const ref = f.objects?.[0];
    const rule = ledger.find((rule) => {
      const native = records.get(rule.id);
      return native && (f.rules ?? []).includes(native.nativeId);
    });
    const obj =
      ref &&
      objects.find((o) => {
        const native = records.get(o.id);
        return (
          native &&
          native.nativeId === ref.name &&
          native.kind.replaceAll('_', '-') === ref.kind.replaceAll('_', '-')
        );
      });
    return {
      id: f.id,
      target:
        [...(f.rules ?? []), ...(f.objects ?? []).map((o) => o.name)].join(
          '、',
        ) || f.id,
      type: categories[f.category] ?? f.category,
      reason: [
        f.detail,
        ...(f.reasons ?? []),
        f.evidence === 'static' ? '配置快照' : f.evidence,
      ]
        .filter(Boolean)
        .join(' · '),
      state: f.tier === 'safe' ? 'ready' : 'review',
      objectId: obj?.id,
      ruleId: rule?.id,
    };
  });
}
