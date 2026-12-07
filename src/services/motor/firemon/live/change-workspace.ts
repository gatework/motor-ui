import { request } from '../../http';
import { getCurrentUser } from '../../session';
import type {
  ChangeActor,
  ChangeOrder,
  ChangeOrderScope,
  ChangeStatus,
  ChangeSubmitInput,
  DeploymentTask,
  OrderEvent,
  TaskLog,
  TaskStage,
  TaskStatus,
} from '../change-workflow';
import { submitLiveRow } from './traffic';

const root = '/netops/firemon/deployments';
export type ChangeWorkspace = { orders: ChangeOrder[]; notice?: string };
interface EventRecord {
  id: number;
  actorId?: number;
  action: string;
  detail: string;
  createdAt: string;
}
interface Readback {
  id: number;
  step: number;
  command: string;
  output: string;
  written: number;
  complete: boolean;
  writeUnconfirmed: boolean;
  createdAt: string;
}
interface ReviewedPlan {
  instanceId: number;
  snapshotId: number;
  expected: string;
  instanceName?: string;
  context?: string;
  policyContextId: number;
  baseline: string;
  rowKey?: string;
  batchId?: string;
  rows?: {
    key: string;
    source: string;
    destination: string;
    service: string;
    notes: string;
  }[];
  inputs?: { fromZone: string; toZone: string }[];
  changes?: {
    kind: string;
    rule: string;
    sources: string[];
    destinations: string[];
    services: string[];
  }[];
}
interface Target {
  id: number;
  deviceName: string;
  deviceIp: string;
  profile: string;
  script: string;
  scriptSha256?: string;
  status: string;
  attempted: boolean;
  completedSteps: number;
  errorCode: string;
  startedAt?: string;
  finishedAt?: string;
  output?: string;
  receipts?: Readback[];
  managed?: {
    parameters: ReviewedPlan;
    sourceId: number;
    sourceVersion: number;
    commands: string[];
  };
}
interface OrderRecord {
  id: number;
  title: string;
  status: string;
  createdBy: number;
  lastEditorId?: number;
  approvedBy?: number;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
  version: number;
  windowStart?: string;
  windowEnd?: string;
  sourceOrderId?: number;
  retryOfId?: number;
  targets: Target[];
  events: EventRecord[];
}
interface ApiPage {
  list: OrderRecord[];
  count: number;
  pageIndex: number;
  pageSize: number;
  actors: ChangeActor[];
  executionEnabled: boolean;
}
const eventNames: Record<string, string> = {
  create: '提交申请',
  approve: '独立审批通过',
  return: '退回修改',
  execute: '加入下发队列',
  cancel: '取消工单',
  reconcile: '核对配置回读',
  update: '修改工单',
};
function mapStatus(row: OrderRecord): ChangeStatus {
  if (row.status === 'draft' || row.status === 'scheduled')
    return row.approvedBy ? 'queued' : 'pending_approval';
  if (row.status === 'queued' || row.status === 'running') return 'running';
  if (row.status === 'uncertain') return 'unknown';
  if (row.status === 'partially_failed') return 'failed';
  if (['returned', 'cancelled', 'succeeded', 'failed'].includes(row.status))
    return row.status as ChangeStatus;
  return 'unknown';
}
const targetStatuses: Record<string, TaskStatus> = {
  pending: 'queued',
  running: 'running',
  succeeded: 'succeeded',
  failed: 'failed',
  uncertain: 'unknown',
  cancelled: 'cancelled',
};
function taskEvidence(row: OrderRecord, target: Target): DeploymentTask {
  const plan = target.managed?.parameters;
  const status = targetStatuses[target.status] ?? 'unknown';
  const stage =
    status === 'succeeded' ||
    (status === 'unknown' &&
      target.completedSteps > 0 &&
      target.completedSteps === target.managed?.commands.length)
      ? 'verify'
      : target.attempted
        ? 'apply'
        : 'precheck';
  const stages: TaskStage[] = [
    { key: 'precheck', label: '下发前检查', status: 'pending' },
    { key: 'apply', label: '写入配置', status: 'pending' },
    { key: 'verify', label: '回读验证', status: 'pending' },
  ];
  if (target.attempted || status === 'succeeded')
    stages[0].status = 'succeeded';
  for (const step of stages) {
    if (status === 'succeeded') step.status = 'succeeded';
    else if (
      step.key === stage &&
      (status === 'failed' || status === 'running' || status === 'unknown')
    )
      step.status = status;
  }
  if (target.errorCode === 'already_satisfied')
    stages[1].detail = '配置已满足，未重复写入。';
  const logs: TaskLog[] = (target.receipts ?? []).map((r) => ({
    id: `receipt-${r.id}`,
    at: r.createdAt,
    stage: 'apply',
    level: r.writeUnconfirmed ? 'warning' : r.complete ? 'success' : 'info',
    message: [`步骤 ${r.step} · ${r.command}`, r.output]
      .filter(Boolean)
      .join('\n'),
  }));
  if (target.finishedAt && (target.output || target.errorCode))
    logs.push({
      id: `result-${target.id}`,
      at: target.finishedAt,
      stage,
      level:
        status === 'succeeded'
          ? 'success'
          : status === 'unknown'
            ? 'warning'
            : 'error',
      message: [target.errorCode, target.output].filter(Boolean).join('\n'),
    });
  return {
    id: String(target.id),
    orderId: String(row.id),
    instanceId: plan?.instanceId ?? 0,
    deviceName: plan?.instanceName || target.deviceName || target.deviceIp,
    context: plan?.context || '—',
    member: target.deviceName || target.deviceIp,
    haPeer: '—',
    status,
    stage,
    attempt: 1,
    stages,
    logs,
    error: target.errorCode || undefined,
  };
}

export function mapChangeOrder(
  row: OrderRecord,
  actors: ChangeActor[],
  executionEnabled: boolean,
): ChangeOrder {
  const identity = (id: number): ChangeActor =>
    actors.find((a) => a.id === id) ?? {
      id,
      username: `#${id}`,
      name: `账号 #${id}`,
    };
  const target = row.targets[0],
    managed = target?.managed,
    p = managed?.parameters,
    lines = p?.rows ?? [];
  const strings = (values: (string | undefined)[]) =>
    Array.from(new Set(values.filter(Boolean))).join('、') || '—';
  const approved = [...row.events]
    .reverse()
    .find((e) => e.action === 'approve');
  const status = mapStatus(row);
  const events: OrderEvent[] = row.events.map((e) => ({
    id: String(e.id),
    at: e.createdAt,
    type:
      e.action === 'return'
        ? 'returned'
        : e.action === 'cancel'
          ? 'cancelled'
          : e.action,
    title: eventNames[e.action] ?? e.action,
    detail: e.detail,
    actorName: e.actorId ? identity(e.actorId).name : 'Motor',
  }));
  const commands =
    managed?.commands ?? target?.script?.split('\n').filter(Boolean) ?? [];
  return {
    id: String(row.id),
    number: `#${row.id}`,
    title: row.title,
    status,
    requester: identity(row.createdBy),
    lastEditorId: row.lastEditorId,
    submittedAt: row.createdAt,
    updatedAt: row.updatedAt,
    revision: row.version,
    requestKey: String(row.id),
    sourceOrderId: row.sourceOrderId ? String(row.sourceOrderId) : undefined,
    retryOfId: row.retryOfId ? String(row.retryOfId) : undefined,
    batchId: p?.batchId,
    rowKey: p?.rowKey,
    windowStart: row.windowStart,
    windowEnd: row.windowEnd,
    executionEnabled,
    canRetry:
      status === 'failed' &&
      row.targets.length === 1 &&
      Boolean(managed) &&
      !target.attempted &&
      target.completedSteps === 0 &&
      !target.receipts?.some(
        (r) => r.written > 0 || r.complete || r.writeUnconfirmed,
      ),
    canReconcile:
      status === 'unknown' && row.targets.length === 1 && Boolean(managed),
    intent: {
      source: strings(lines.map((l) => l.source)),
      destination: strings(lines.map((l) => l.destination)),
      service: strings(lines.map((l) => l.service || '任意')),
      reason: lines
        .map((l) => l.notes)
        .filter(Boolean)
        .join('；'),
    },
    plan: {
      instanceId: p?.instanceId ?? 0,
      snapshotId: p?.snapshotId ?? 0,
      deviceName:
        p?.instanceName || target?.deviceName || target?.deviceIp || '—',
      context: p?.context || '—',
      member: target?.deviceName || target?.deviceIp || '—',
      haPeer: '—',
      sourceZone: strings((p?.inputs ?? []).map((x) => x.fromZone)),
      destinationZone: strings((p?.inputs ?? []).map((x) => x.toZone)),
      ruleName: strings((p?.changes ?? []).map((x) => x.rule)),
      commands,
      summary:
        (p?.changes ?? [])
          .map((x) => [x.kind, x.rule].filter(Boolean).join(' '))
          .join('、') || row.title,
      digest: p?.expected || target?.scriptSha256 || '—',
    },
    approval:
      row.approvedBy && approved
        ? {
            actor: identity(row.approvedBy),
            at: approved.createdAt,
            comment: approved.detail,
            revision: managed?.sourceVersion ?? row.version,
            planDigest: p?.expected || '—',
          }
        : undefined,
    tasks: ['pending_approval', 'returned'].includes(status)
      ? []
      : row.targets.map((t) => taskEvidence(row, t)),
    events,
  };
}

async function requireActor(actorId: number) {
  const user = await getCurrentUser();
  if (user.id !== actorId) throw new Error('登录账号已变化，请刷新页面。');
  return user;
}
export async function listChangeOrders(
  actorId: number,
  scope: ChangeOrderScope = 'own',
  signal?: AbortSignal,
): Promise<ChangeWorkspace> {
  await requireActor(actorId);
  const orders: ChangeOrder[] = [];
  for (let index = 1; ; index++) {
    const data = await request<ApiPage>(`${root}/workspace`, {
      query: { pageIndex: index, pageSize: 200, mine: scope === 'own' },
      signal,
    });
    orders.push(
      ...data.list.map((row) =>
        mapChangeOrder(row, data.actors, data.executionEnabled),
      ),
    );
    if (data.list.length === 0 || index * data.pageSize >= data.count) break;
  }
  return { orders };
}
export async function loadChangeOrder(
  id: string,
  fallback?: ChangeOrder,
  signal?: AbortSignal,
): Promise<ChangeOrder> {
  const row = await request<OrderRecord>(`${root}/${encodeURIComponent(id)}`, {
    signal,
  });
  row.targets = await Promise.all(
    row.targets.map((t) =>
      request<Target>(`${root}/${row.id}/targets/${t.id}`, { signal }),
    ),
  );
  const users: ChangeActor[] = [];
  if (fallback) {
    users.push(fallback.requester);
    if (fallback.approval) users.push(fallback.approval.actor);
  }
  const live = mapChangeOrder(row, users, Boolean(fallback?.executionEnabled));
  if (fallback)
    live.events = live.events.map((e) => ({
      ...e,
      actorName:
        fallback.events.find((item) => item.id === e.id)?.actorName ??
        e.actorName,
    }));
  return live;
}
export async function submitChangeOrder(
  actorId: number,
  input: ChangeSubmitInput,
) {
  await requireActor(actorId);
  const id = await submitLiveRow(input, actorId);
  return loadChangeOrder(String(id));
}
export async function updateOrder(
  id: string,
  action: 'approval' | 'return' | 'cancel' | 'execute' | 'retry' | 'reconcile',
  body?: unknown,
) {
  const result = await request<{ id: number } | undefined>(
    `${root}/${encodeURIComponent(id)}/${action}`,
    { method: action === 'approval' ? 'PUT' : 'POST', body },
  );
  return String(result?.id ?? id);
}
